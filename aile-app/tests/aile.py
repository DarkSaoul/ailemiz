"""Geçici hesaplar ve sanal kamera kullanır. Gerçek Telegram botuna bağlanmaz."""
from urllib.parse import quote
from urllib.request import urlopen
from sunucu import Server, ROOT
from playwright.sync_api import sync_playwright, expect


def exercise(v):
    a = v.admin
    bid, link, b = v.add('Bora')
    _, other, c = v.add('Cem')
    m = v.req('message', a, dict(to=bid, text='Selam'))
    def update(actor, action, status=200, **args):
        return v.req('family/update', actor, dict(action=action, id=m['id'], **args), status)
    update(c, 'pin', 404, value=True)
    update(b, 'edit', 403, text='başka')
    update(a, 'edit', text='İstanbul')
    update(b, 'pin', value=True)
    assert update(b, 'react', emoji='👍')['reactions'][bid] == '👍'
    assert len(v.req('family/find?filter=pins&with='+bid, a)) == 1
    assert len(v.req('family/find?filter=text&q=istanbul&with='+bid, a)) == 1
    assert not v.req('family/find?filter=text&q=istanbul&with='+bid, c)
    v.req('message', b, dict(to='aile', text='hayır',reply=m['id']),400)
    reply = v.req('message', b, dict(to=v.aid, text='Tamam',reply=m['id']))
    assert reply['quote']['body']=='İstanbul'
    v.req('delete', a, dict(id=m['id']))
    assert v.req('messages?with='+bid,a)[-1]['quote']['kind']=='deleted'
    print('OK  Özel sohbet, düzenleme, tepki, sabitleme, arama ve yanıt gizliliği')
    raw=b'%PDF-test'
    file=v.req('attachment?to='+bid+'&name='+quote('ev notu.pdf'),a,raw)
    src='attachment/'+file['body']
    assert v.req(src,b,raw=True)==raw
    v.req(src,c,status=404)
    video=b'\x00\x00\x00\x18ftypisom'+bytes(512)
    v.req('attachment?to='+bid+'&name=test.mp4&video=1',a,video)
    v.req('attachment?to=aile&name=test.mp4&video=1',a,video)
    album=v.req('family/find?filter=album',c)
    assert len(album)==1 and album[0]['to']=='aile'
    v.req('delete',a,dict(id=file['id']))
    v.req(src,b,status=404)
    print('OK  Dosya erişimi, silme ve yalnız ortak videolardan oluşan albüm')
    def board(actor, action, status=200, **args):
        return v.req('family/board',actor,dict(action=action,**args),status)
    board(b,'add',kind='event',title='Doğum günü',date='2024-02-29', annual=True)
    board(b,'add',400,kind='event',title='Hatalı',date='2026-02-29')
    board(a,'add',kind='shop',title='Süt')
    board(b,'add',kind='poll',title='Yemek',options=['Köfte','Balık'])
    p,s,e=v.req('family/board',c)
    board(c,'delete',403,id=e['id'])
    board(c,'buy',id=s['id'],value=True)
    board(c,'vote',id=p['id'],value=1)
    board(b,'close',id=p['id'])
    board(c,'vote',403,id=p['id'],value=0)
    assert v.req('family/board',a)[1]['bought']
    l=v.req('family/location',b,dict(action='start',lat=40,lng=30,minutes=15))
    loc=v.req('family/locations',c)[0]
    assert not ('key' in loc or 'share' in loc)
    v.req('family/location',b,dict(action='stop',share=l['share']))
    assert not v.req('family/locations',c)
    for action in ['arrived','sos']:
        assert v.req('family/broadcast',a,dict(action=action))['kind']==action
    print('OK  Takvim, anket, alışveriş, konum durdurma, eve varış ve acil yardım')
    v.req('admin/dashboard',b,status=403)
    x=v.req('admin/dashboard',a)
    device=next(d['id'] for d in x['devices'] if d['uid']==bid)
    v.req('admin/revoke',a,dict(device=device))
    v.req('me',b,status=401)
    v.req('admin/member-password',a,dict(id=bid,login='borab',password='test-pass123'))
    v.req('login',None,dict(invite=link.rsplit('/',1)[1]),401)
    v.req('password/login',None,dict(account='borab',password='bad'),401)
    _,h=v.req('password/login',None,dict(account='borab',password='test-pass123'),headers=True)
    assert v.req('me',h['Set-Cookie'].split(';')[0])['me']['id']==bid
    assert v.req('admin/dashboard',a)['failures']
    link=v.req('admin/renew',a,dict(id=bid,restoreInvite=True))['link']
    print('OK  Cihaz iptali, yeni üye şifresi, davet yenileme ve giriş günlüğü')
    return [v.adminlink,link,other]


def browser_tests(v,links):
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        def tab(link):
            page=browser.new_page(viewport={'width':360,'height':780},permissions=['camera','microphone','geolocation'],geolocation=dict(latitude=39,longitude=32))
            page.set_default_timeout(9000)
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.goto(link,wait_until='domcontentloaded')
            page.locator('.tabs').wait_for()
            page.wait_for_timeout(300)
            return page
        tabs=[tab(x) for x in links]
        a,b,c=tabs
        def click(page,text):
            page.get_by_text(text,exact=True).first.click()
        for page in tabs:
            click(page,'Ailem')
            page.locator('.roomInvite').click()
            page.locator('#meeting').wait_for()
            page.wait_for_timeout(350)
        for page in tabs:
            expect(page.locator('.meetingTile')).to_have_count(3)
            page.wait_for_function('''()=>[...document.querySelectorAll(".meetingTile video")].every(x=>x.readyState>=2 && x.videoWidth>0)''',timeout=17000)
        print('OK  Üç cihazda karşılıklı ses ve video akışları')
        a.evaluate('''()=>{navigator.mediaDevices.getDisplayMedia=()=>navigator.mediaDevices.getUserMedia({video:true})}''')
        click(a,'Ekran paylaş')
        click(a,'Paylaşımı bitir')
        click(a,'Kamerayı kapat')
        click(a,'Kamerayı aç')
        for page in tabs: click(page,'Ayrıl')
        click(a,'Aramalar')
        expect(a.locator('.collection .row')).to_have_count(1)
        print('OK  Sanal ekran paylaşımı, kameraya dönüş, ayrılma ve arama geçmişi')
        click(a,'Ailem')
        click(a,'Alışveriş')
        a.get_by_label('Alınacak ürün').fill('Elma')
        click(a,'Listeye ekle')
        a.get_by_text('Elma',exact=True).wait_for()
        click(a,'Ayarlar')
        a.get_by_label('Gece modu').check()
        a.get_by_label('Yazı boyutu').select_option('xl')
        click(a,'Sohbetler')
        a.locator('.grid .tile').first.click()
        b.locator('.tabs').get_by_text('Sohbetler').click()
        b.locator('.grid .tile').first.click()
        a.locator('.write textarea').fill('Örnek cümle')
        b.get_by_text('Yazıyor…').wait_for()
        a.locator('.write .send:visible').click()
        a.locator('.m.me .more').last.click()
        click(a,'Düzenle')
        a.locator('.write textarea').fill('Değişiklik')
        a.locator('.write .send:visible').click()
        b.locator('.m').filter(has_text='Değişiklik').locator('.more').click()
        click(b,'❤️')
        a.locator('.reacts').wait_for()
        assert not errors,errors
        print('OK  Alışveriş, tercihler, yazıyor bilgisi, düzenleme ve tepki arayüzü')
        browser.close()


if __name__=='__main__':
    v=Server()
    try:
        links=exercise(v)
        browser_tests(v,links)
        v.stop()
        v.env['ORIGIN']=v.url+'/aile'
        v.start()
        with urlopen(v.url) as r:
            assert 'href="/aile/style.css"' in r.read().decode()
        assert '/aile/d/' in v.req('admin/add',v.admin,dict(name='Test'))['link']
        print('OK  Alt dizin ve davet bağlantıları')
    finally:
        v.close()
