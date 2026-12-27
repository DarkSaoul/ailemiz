"""Yalnız geçici verilerle çalışan entegrasyon testleri."""
import atexit
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import time
import unittest
import urllib.request
import urllib.error

ROOT = Path(__file__).resolve().parents[1]


def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


class Server:
    def __init__(self, tail=None):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.d = self.base / 'data'
        self.b = self.base / 'daily'
        self.url = 'http://127.0.0.1:' + str(free_port())
        self.env = dict(PATH=os.environ['PATH'], PORT=self.url.split(':')[-1], ORIGIN=self.url,
                        BACKUP_DIR=str(self.b), DATA_DIR=str(self.d), NODE_NO_WARNINGS='1')
        self.cmd = ['node', str(ROOT / 'server.js')]
        self.adminlink = subprocess.check_output(self.cmd + ['yonetici', 'Deneme'], env=self.env, text=True).strip()
        if tail is not None:
            (self.d / 'messages.jsonl').write_bytes(tail)
        self.start()
        atexit.register(self.close)
        self.admin = self.login(self.adminlink)
        self.aid = self.req('me', self.admin)['me']['id']

    def stop(self):
        if self.s.poll() is None:
            self.s.terminate()
            self.s.wait(5)
        self.s.stdout.close()

    def close(self):
        self.stop()
        self.tmp.cleanup()
        atexit.unregister(self.close)

    def start(self):
        self.s = subprocess.Popen(self.cmd, env=self.env, stdout=subprocess.PIPE, text=True)
        assert 'Ailemiz' in self.s.stdout.readline()
        for _ in range(200):
            if list(self.b.glob('*.aile')):
                break
            time.sleep(.025)
        else:
            raise RuntimeError('Yedek oluşturulmadı')

    def req(self, api, cookie=None, payload=None, status=200, raw=False, headers=False):
        h = {'X-Aile': '1'}
        if cookie:
            h['Cookie'] = cookie
        if payload is not None and not isinstance(payload, bytes):
            h['Content-Type'] = 'application/json'
            payload = json.dumps(payload).encode()
        try:
            r = urllib.request.urlopen(urllib.request.Request(self.url + '/api/' + api, data=payload, headers=h), timeout=15)
        except urllib.error.HTTPError as error:
            r = error
        with r:
            assert r.status == status, (api, r.status, status)
            if api == 'login' and status == 200:
                return r.headers['Set-Cookie'].split(';')[0]
            buf = r.read()
            result = buf if raw else json.loads(buf)
            return (result, r.headers) if headers else result

    def login(self, url):
        return self.req('login', None, {'invite': url.split('/')[-1]})

    def add(self, name):
        x = self.req('admin/add', self.admin, {'name': name})
        return x['id'], x['link'], self.login(x['link'])

    def enable_password(self, pw, telegram=False):
        self.stop()
        subprocess.run(self.cmd + ['yonetici-sifre'], env=self.env, input=pw.encode(), check=True, capture_output=True)
        if telegram:
            import hashlib
            nonce = 'demo-pairing-temporary-test-link'
            (self.d / 'telegram.token').write_text('123:local-test')
            (self.d / 'telegram.json').write_text(json.dumps(dict(
                bot=123, pending=hashlib.sha256(nonce.encode()).hexdigest(), expires=int(time.time()*1000)+120000)))
            fake = self.base / 'telegram-test.cjs'
            fake.write_text('''
const fs = require('node:fs');
const command = '/start demo-pairing-temporary-test-link';
globalThis.fetch = async (url, opt) => {
    let result;
    if (url.endsWith('/getUpdates')) {
        result = [
          {update_id:10,message:{text:command,chat:{id:-1,type:'group'},from:{id:10}}},
          {update_id:11,message:{text:'/start',chat:{id:20,type:'private'},from:{id:20}}},
          {update_id:12,message:{text:command,chat:{id:30,type:'private'},from:{id:30}}}
        ];
    } else if (url.endsWith('/sendMessage')) {
        const msg = JSON.parse(opt.body);
        if (msg.chat_id !== 30) throw Error('Beklenmeyen hedef');
        fs.writeFileSync(process.env.DATA_DIR+'/out.json',opt.body);
        result = {chat:{id:msg.chat_id}};
    } else throw Error('Beklenmeyen ağ çağrısı');
    return {ok:true,json:async()=>({ok:true,result})};
};
''')
            self.env['NODE_OPTIONS'] = '--require=' + str(fake)
        self.start()

    def password_login(self, pw):
        _, headers = self.req('password/login', None, dict(password=pw), headers=True)
        assert 'HttpOnly' in headers['Set-Cookie']
        return headers['Set-Cookie'].split(';')[0]

    def reset_url(self):
        msg = json.loads((self.d / 'out.json').read_text())
        assert msg['chat_id'] == 30 and msg['link_preview_options']['is_disabled']
        return next(line for line in msg['text'].splitlines() if line.startswith(self.url + '/#sifre='))

    def snapshot(self):
        self.stop()
        next(self.b.glob('*.aile')).rename(self.base / 'ilk.aile')
        self.start()
        return next(self.b.glob('*.aile'))


class Tests(unittest.TestCase):
    def server(self, tail=None):
        v = Server(tail)
        self.addCleanup(v.close)
        return v

    def test_yarim_ve_satir_sonu_eksik_kayit(self):
        item = dict(id=8, to='aile', kind='text', at=100, body='çığ', **{'from': 'tester'})
        for tail in [b'', b'\n{"id":9']:
            raw = json.dumps(item).encode() + tail
            v = self.server(raw)
            sent = v.req('message', v.admin, dict(to='aile', text='yeni'))
            self.assertEqual(sent['id'], 9)
            for _ in range(2):
                v.stop()
                v.start()
                self.assertEqual(v.req('messages?with=aile', v.admin), [item, sent])
            self.assertEqual((v.d / 'messages.jsonl').read_bytes(), raw)
            if tail:
                self.assertTrue((v.d / 'messages.jsonl.yarim').exists())

    def test_yonetici_sifresi(self):
        v = self.server()
        bid, _, b = v.add('Bora')
        pw = 'ornek-deneme-parolasi'
        v.enable_password(pw)
        self.assertNotIn(pw,(v.d / 'db.json').read_text())
        v.req('me', v.admin, status=401)
        v.req('login', None, dict(invite=v.adminlink.split('/')[-1]), 401)
        v.req('password/login', None, dict(password='deneme-yanlis'), 401)
        ad = v.password_login(pw)
        other = v.password_login(pw)
        v.req('admin/code', ad, dict(id=bid), 404)
        v.req('code', ad, dict(code=''), 404)
        self.assertEqual(v.req('me', b)['me']['id'],bid)
        v.req('admin/password', b, dict(password=pw), 403)
        v.req('admin/link', ad, dict(id=v.aid), 400)
        v.req('password/forgot', None, {}, 503)
        v.req('admin/password', ad, dict(current='yanlis-deneme',password='baska-parola'), 400)
        v.req('admin/password', ad, dict(current=pw,password='baska-parola'))
        v.req('me', other, status=401)
        self.assertTrue(v.req('me', ad)['me']['passwordSet'])
        v.stop()
        v.start()
        v.req('password/login', None, dict(password=pw), 401)
        second = v.password_login('baska-parola')
        v.req('admin/logout', second, {})
        v.req('me', second, status=401)
        self.assertEqual(v.req('me', b)['me']['id'],bid)

    def test_sifirlama(self):
        v = self.server()
        v.enable_password('deneme-parolasi',telegram=True)
        ad = v.password_login('deneme-parolasi')
        self.assertTrue(v.req('me',ad)['me']['telegramReady'])
        self.assertEqual(v.req('password/forgot',None,{}),{'ok':1})
        v.req('password/forgot',None,{},429)
        url = v.reset_url()
        tok = url.split('#sifre=')[1]
        v.req('password/reset',None,dict(password='yeni-sifre',token='eksik'),400)
        v.req('password/reset',None,dict(password='kisa',token=tok),400)
        v.req('password/reset',None,dict(password='yeni-sifre',token=tok))
        v.req('me',ad,status=401)
        v.req('password/reset',None,dict(password='yeni-sifre2',token=tok),400)
        v.req('password/login',None,dict(password='deneme-parolasi'),401)
        self.assertTrue(v.req('me',v.password_login('yeni-sifre'))['me']['admin'])

    def test_yazma_hatasi(self):
        v = self.server()
        bid, _, b = v.add('Bora')
        photo = v.req('photo?to=' + bid, v.admin, b'\xff\xd8\xff' + bytes(200))
        db = sqlite3.connect(v.d / 'messages.sqlite')
        self.addCleanup(db.close)
        for op in ['UPDATE', 'INSERT']:
            db.execute(f"CREATE TRIGGER test_{op} BEFORE {op} ON messages BEGIN SELECT RAISE(ABORT,'test'); END")
        v.req('delete', v.admin, dict(id=photo['id']), 500)
        v.req('message', v.admin, dict(to=bid, text='hata'), 500)
        self.assertEqual(v.req('messages?with=' + v.aid, b), [photo])
        self.assertTrue((v.d / 'photos' / photo['body']).is_file())
        db.executescript('DROP TRIGGER test_INSERT; DROP TRIGGER test_UPDATE;')
        m = v.req('message', v.admin, dict(to=bid, text='tamam'))
        self.assertEqual(m['id'], photo['id'] + 1)

    def test_yedek_geri_donus(self):
        v = self.server()
        ad = v.admin
        bid, _, b = v.add('Bora')
        jpeg = b'\xff\xd8\xff' + bytes(200)
        v.req('avatar', ad, jpeg)
        avatar = v.req('me', ad)['me']['avatar']
        photo = v.req('photo?to=' + bid, ad, jpeg)
        voice = v.req('voice?to=' + bid + '&sec=1', ad, b'OggS' + bytes(150))
        daily = v.snapshot()
        v.req('admin/backup', ad, status=405)
        v.req('admin/backup', b, dict(password='test'), status=403)
        v.req('admin/backup', ad, dict(password='test'), status=400)
        manual = v.base / 'indir.aile'
        password = 'Test-123-deneme-456'
        manual.write_bytes(v.req('admin/backup', ad, dict(password=password), raw=True))
        for m in [photo, voice]:
            v.req('delete', ad, dict(id=m['id']))
        v.req('avatar', ad, jpeg)
        self.assertEqual(v.req('messages?with=' + bid, ad)[-1]['kind'], 'deleted')
        for i, archive in enumerate([manual, daily]):
            new = v.base / ('restore' + str(i))
            cmd = ['node', str(ROOT / 'yedek.js'), str(archive), str(new)]
            self.assertTrue(archive.read_bytes().startswith(b'AILE1'))
            wrong = subprocess.run(cmd, input=b'wrong', capture_output=True)
            self.assertNotEqual(wrong.returncode, 0)
            self.assertFalse(new.exists())
            if i:
                cmd.append(str(v.d / 'yedek.key'))
            subprocess.run(cmd, input=password.encode(), check=True, capture_output=True)
            db = json.loads((new / 'db.json').read_text())
            self.assertNotIn('vapid', db)
            self.assertFalse(db['sessions'])
            self.assertTrue(all(not u['subs'] and 'password' not in u for u in db['users']))
            self.assertNotIn(v.adminlink.split('/')[-1], (new / 'db.json').read_text())
            for name in [photo['body'], voice['body'], avatar]:
                self.assertTrue((new / 'photos' / name).is_file())
            sql = sqlite3.connect(new / 'messages.sqlite')
            self.assertEqual(sql.execute('SELECT count(*) FROM messages').fetchone()[0], 2)
            sql.close()

    def test_sohbet_sayfalama_ve_okundu(self):
        v = self.server()
        bid, _, b = v.add('Bora')
        added = [v.req('message', b, dict(to=v.aid, text=str(n))) for n in range(111)]
        v.req('message', b, dict(to='aile', text='grup'))
        self.assertEqual(v.req('messages?with=' + bid, v.admin), added[-50:])
        self.assertEqual(v.req('messages?with=' + bid + '&after=0', v.admin), added[:100])
        self.assertEqual(v.req('messages?with=' + bid + '&after=100', v.admin), added[100:])
        v.req('read', v.admin, {'with': bid, 'id': 111})
        me = v.req('me', v.admin)
        self.assertEqual(me['people'][0]['unread'], 0)
        self.assertEqual(me['group']['unread'], 1)

    def test_cevrimdisi(self):
        with tempfile.TemporaryDirectory() as d:
            ip = Path(d) / 'ip'
            ip.write_text('#!/bin/sh\nexit 2\n')
            ip.chmod(0o700)
            result = subprocess.check_output(['bash', str(ROOT / 'yerel.sh'), 'yonetici'],
                                             env=dict(PATH=d + ':' + os.environ['PATH'], DATA_DIR=d))
            self.assertIn(b'http://localhost:3917/d/', result)


if __name__ == '__main__':
    unittest.main(verbosity=2)
