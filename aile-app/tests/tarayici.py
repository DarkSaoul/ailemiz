"""Sanal kamera ve mikrofonla yerel Chromium testleri, Python Playwright gerektirir."""
from playwright.sync_api import sync_playwright, expect
from sunucu import ROOT, Server


def run(v, browser):
    bid, link, b = v.add('Bora')
    errors = []

    def msg(text):
        return v.req('message', b, dict(to=v.aid, text=text))

    def page(url):
        ctx = browser.new_context(viewport={'width': 390, 'height': 750}, permissions=['camera', 'microphone'])
        tab = ctx.new_page()
        tab.set_default_timeout(10000)
        tab.on('pageerror', lambda e: errors.append(e))
        tab.goto(url, wait_until='domcontentloaded')
        tab.locator('.grid .tile').first.wait_for()
        tab.wait_for_timeout(350)
        assert tab.url == v.url + '/'
        return tab

    for n in range(54):
        msg('Deneme yazısı ' + str(n))
    a = page(v.adminlink)
    a.locator('.grid .tile').first.click()
    expect(a.locator('.m')).to_have_count(54)
    a.wait_for_timeout(300)
    assert v.req('me', b)['people'][0]['read'] == 0
    a.locator('.scroll').evaluate('e=>e.scrollTop=0')
    a.wait_for_timeout(150)
    x = msg('ekran dışındaki mesaj')
    a.get_by_text('ekran dışındaki mesaj').wait_for()
    a.wait_for_timeout(300)
    assert a.locator('.m').last.bounding_box()['y'] > 750
    assert v.req('me', b)['people'][0]['read'] < x['id']
    a.context.set_offline(True)
    v.stop()
    v.start()
    for n in range(105):
        f = msg('Arada gelen mesaj ' + str(n))
    a.context.set_offline(False)
    for n in (0, 50, 104):
        text = 'Arada gelen mesaj ' + str(n)
        expect(a.locator('.m').filter(has_text=text).first).to_be_visible(timeout=12000)
    expect(a.locator('.m')).to_have_count(160)
    assert v.req('me', b)['people'][0]['read'] < f['id']
    a.locator('.scroll').evaluate('e=>e.scrollTop=e.scrollHeight')
    a.wait_for_timeout(500)
    assert v.req('me', b)['people'][0]['read'] == f['id']
    print('OK  Ekran dışı mesajlar, yeniden bağlanma, 105 mesajı tamamlama ve okundu bilgisi')

    a.locator('textarea').fill('deneme')
    a.locator('.write .send:visible').click()
    a.locator('.m.me').last.wait_for()
    assert v.req('messages?with=' + v.aid, b)[-1]['body'] == 'deneme'
    v.req('admin/rename', v.admin, dict(id=bid, name='Banu'))
    expect(a.locator('.who b').first).to_have_text('Banu')
    a.locator('input[type=file]').last.set_input_files(str(ROOT / 'public/icon-192.png'))
    a.locator('.m.pic img').last.click()
    a.locator('#photo').wait_for()
    a.locator('#photo .x').click()
    expect(a.locator('#photo')).to_be_hidden()
    a.go_forward()
    expect(a.locator('#photo')).to_be_visible()
    m = v.req('messages?with=' + bid, v.admin)[-1]
    v.req('delete', v.admin, dict(id=m['id']))
    expect(a.locator('#photo')).to_be_hidden()
    expect(a.locator('.gone')).to_have_count(1)
    a.locator('button.mic').click()
    a.locator('.rec .clock').get_by_text('0:01').wait_for()
    a.locator('.rec button').last.click()
    a.locator('.m.voice .pl').last.click()
    expect(a.locator('.m.voice .pl').last).to_have_attribute('aria-label', 'Durdur')
    print('OK  Kişi başlığı, fotoğraf geçmişi, herkesten silme, ses kaydı ve oynatma')

    other = page(link)
    a.get_by_text('Görüntülü', exact=True).click()
    other.get_by_text('Aç', exact=True).click()
    a.locator('.cs').filter(has_text='00:').wait_for(timeout=15000)
    a.get_by_text('Kamerayı kapat', exact=True).click()
    a.locator('video.near').evaluate('e=>window.previous=e.srcObject.getVideoTracks()[0].id')
    a.get_by_text('Çevir', exact=True).click()
    a.wait_for_timeout(1000)
    assert a.locator('video.near').evaluate('''e=>{
      const track=e.srcObject.getVideoTracks()[0];
      return track.id!==window.previous && track.readyState==='live' && !track.enabled;
    }''')
    a.get_by_text('Bitir', exact=True).click()
    other.locator('#call').wait_for(state='hidden')
    print('OK  Görüntülü arama ve kapalı kamera ile kamera değişimi')

    second = page(link)
    pending = []
    second.route('**/api/ice', lambda route: pending.append(route))
    a.get_by_text('Sesli', exact=True).click()
    other.get_by_text('Aç', exact=True).wait_for()
    second.get_by_text('Aç', exact=True).click()
    for _ in range(50):
        if pending:
            break
        second.wait_for_timeout(100)
    assert pending
    other.get_by_text('Aç', exact=True).click()
    a.locator('.cs').filter(has_text='00:').wait_for(timeout=15000)
    pending[0].continue_()
    second.locator('#call').wait_for(state='hidden')
    a.wait_for_timeout(800)
    assert a.locator('#call').is_visible() and other.locator('#call').is_visible()
    other.get_by_text('Bitir', exact=True).click()
    a.locator('#call').wait_for(state='hidden')
    print('OK  İki cihazın aynı sesli aramaya yanıt vermesi')

    other.locator('.grid .tile').first.click()
    other.locator('.m').first.wait_for()
    other.evaluate('''() => {
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async opts => {
        const stream = await getMedia(opts);
        window.testMic = stream.getAudioTracks()[0];
        return stream;
      };
    }''')
    other.locator('button.mic').click()
    other.locator('.rec .clock').get_by_text('0:01').wait_for()
    assert other.evaluate('() => window.testMic.readyState') == 'live'
    v.req('admin/renew', v.admin, {'id': bid})
    other.get_by_text('Bu cihazın erişimi', exact=False).wait_for()
    assert other.evaluate('() => window.testMic.readyState') == 'ended'
    print('OK  Erişim iptalinde kayıt ve mikrofonun durması')

    assert not other.get_by_label('Giriş kodu').count()
    v.enable_password('sanal-deneme-sifresi',telegram=True)
    admin = browser.new_page(viewport={'width':360,'height':740})
    admin.on('pageerror', lambda e: errors.append(e))
    admin.goto(v.url)
    admin.on('dialog',lambda dialog: dialog.accept())
    admin.get_by_text('Şifremi unuttum',exact=True).click()
    admin.get_by_text('Bağlantı Telegram’a gönderildi.',exact=False).wait_for(timeout=8000)
    admin.goto(v.reset_url())
    admin.get_by_label('Yeni şifre',exact=True).fill('ornek-yeni-sifre')
    admin.get_by_label('Yeni şifreyi tekrarlayın').fill('ornek-yeni-sifre')
    admin.get_by_text('Şifreyi kaydet',exact=True).click()
    admin.get_by_label('Yönetici şifresi').fill('ornek-yeni-sifre')
    admin.get_by_text('Giriş yap',exact=True).click()
    admin.locator('.grid .tile').first.wait_for()
    assert admin.url == v.url + '/'
    print('OK  Telegram taklidiyle sıfırlama ve yönetici girişi')
    admin.get_by_label('Aileyi yönet').click()
    admin.get_by_text('Yedeği indir', exact=True).click()
    for field in admin.locator('input[type=password]').all():
        field.fill('yerel deneme parolası')
    with admin.expect_download() as download:
        admin.get_by_text('Şifrele ve indir').click()
    assert download.value.path().read_bytes().startswith(b'AILE1')
    assert not errors, errors
    print('OK  Yönetim ekranından şifreli yedek indirme')


if __name__ == '__main__':
    server = Server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--use-fake-device-for-media-stream',
                                               '--use-fake-ui-for-media-stream',
                                               '--autoplay-policy=no-user-gesture-required'])
            run(server, browser)
            browser.close()
    finally:
        server.close()
