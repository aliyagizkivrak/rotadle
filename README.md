<p align="center"><img src="logo.svg" width="96" alt="Rotadle logosu: iki hattan oluşan, aktarma duraklı bir R"></p>

# Rotadle İstanbul

İstanbul toplu taşımasıyla günlük en hızlı rota bulmacası. Her gün herkes aynı iki istasyonu görür; amaç, aralarındaki en hızlı yolculuğun hat sırasını üç denemede bulmak.

*A daily Istanbul public-transport puzzle: guess the sequence of lines (metro, tram, Marmaray, Metrobüs, ferry) for the fastest trip between two stations, in three tries.*

**Oyna:** https://aliyagizkivrak.github.io/rotadle/

## Nasıl oynanır

- Her gün herkes aynı 5 turu oynar; günün en yüksek puanı 500. Günün turlarını bitirince önceki günler **Arşiv**'den oynanabilir (arşiv oyunları seriye sayılmaz, puanları gönderilmez).
- Her turda iki istasyon verilir. Hatları bineceğin sırayla seç, örneğin `M4 → Marmaray → M2`. Seçtiğin bir hattı kaldırmak için üstüne dokun. Aktarma istasyonlarını oyun kendisi bulur.
- Çalışan her rota kabul edilir ve tur biter. Süre modeli tahmini olduğu için en hızlıya **3 dakikaya kadar** yakın rotalar en hızlı sayılır ve 100 puan alır; daha yavaşsa (en hızlı süre ÷ (senin süren − 3))² × 100.
- Bağlanmayan rota yanlıştır: bir hak gider, 15 puan düşer. Her turda 3 hak var. Aynı rotayı tekrar denemek hak yemez.
- İpucu 10 puan götürür; pes etmek ya da atlamak turdan 0 puan alır.
- Harita tur bitene kadar hatları göstermez; bitince en hızlı rota çizilir.
- 20 Aralık 2026'dan itibaren **pazar günleri** günlük bulmacanın son turu kurallıdır (kurallar aşağıda, İmkânsız moddakilerle aynı). İlk dört tur ve önceki günler değişmez.

### Randevu

Ayrı bir oyun: her turda iki istasyon ve bir **hedef süre** verilir (ör. 52 dk). En hızlı rota değil, o sürede varan rota aranır.

- Hedef, en hızlı rotadan 7–35 dakika yavaş olan doğal bir rotanın süresidir (en fazla 3 hat, aynı hat iki kez yok, Boğaz'ı boşuna iki kez geçmek yok).
- Rotan hedefe 3 dakikaya kadar yakınsa tam puan. Çalışan ama erken ya da geç kalan rota süresini gösterir ve bir hak harcar.
- Tur sonunda en yakın deneme sayılır: 3 dakikanın ötesinde her dakika 5 puan (en az 5). Bağlanmayan rota −15, ipucu −10.
- Günlük Randevu herkes için aynıdır (`R_SEED`); serbest oyunda istediğin kadar oynanır.

### Serbest oyun

Rastgele 5 tur. Başlarken ayarlar seçilir:

- **Oyun:** En hızlı rota ya da Randevu.
- **Yaka:** Hepsi, yalnız Avrupa ya da yalnız Anadolu (başlangıç ve varış aynı yakada).
- **Zorluk:**
  - *Kolay:* sadece hat sırası.
  - *Zor:* her aktarmanın hangi istasyonda olacağı da seçilir.
  - *İmkânsız:* Zor moda ek olarak her turda bir kural var. Kural cevabı 4–25 dakika değiştirecek şekilde seçilir:
    - **Arıza / Lodos / Fırtına / Yol çalışması:** bir hat (vapurlar, teleferikler, Metrobüs) çalışmıyor.
    - **Zorunlu hat**, **uğrak istasyon** (bazen turist rehberi: Sultanahmet, Galata Kulesi için Şişhane…) ya da **iki uğrak**, sıra serbest.
    - **Kalabalıktan kaç:** maç, konser ya da akşam yoğunluğu yüzünden bir istasyonda inip binmek ve aktarma yok (üstünden geçmek serbest).
    - **İstasyon bakımda:** en hızlı rotanın aktarma istasyonlarından biri (ör. Mecidiyeköy) kapalı; trenler durmadan geçer.
    - **Boğaz geçişi:** karşıya yalnızca vapurla, yalnızca Marmaray'la, yalnızca köprüden (Metrobüs) ya da maraton günü köprü kapalı.
    - **Sadece raylı**, **metro yok**, **her binişte farklı araç türü**, **en az 3 araç türü**, **yalnızca tek numaralı hatlar** (çift numaralılar, Marmaray, Metrobüs ve vapur yok), **artan hat numaraları**.
    - **Bacakların ağrıyor:** aktarmalarda toplam yürüme sınırı.
    - **Git-dön:** varıştan başlangıca geri dönülür; dönüşte gidişteki hatlar kullanılamaz. Hatlar arasına `↩ Dönüş` ayracı konur.

Günlük bulmaca her zaman Kolay modda oynanır (pazar günlerinin kurallı turu da).

## Süre modeli

Süre = araçta geçen süre + aktarma yürüyüşü + her binişte ortalama bekleme (sefer aralığının yarısı). Hafta içi gündüz, aksaklıksız bir gün varsayılır.

- Araç süreleri, hatların yayımlanmış uçtan uca sürelerinin istasyonlar arası mesafeye göre dağıtılmasıyla elde edildi.
- Aktarma süreleri tahmini; büyük aktarma noktalarında elle ayarlandı, sahada ölçülmedi.
- Süreler Google Maps'ten alınmıyor. Maps Platform şartları API sonuçlarını saklamayı ve onlardan içerik türetmeyi kısıtlıyor.

## Geliştirme

Sunucu yok: oyun tek bir statik `index.html` dosyası. Rota arama ve bulmaca seçimi tarayıcıda çalışır. Harita, oyuncu rotayı bulana kadar hatları göstermez; yalnızca başlangıç ve varış işaretlidir.

```bash
python3 assemble.py      # page.tmpl.html + engine.js + net.json -> index.html
node test.js             # rota regresyon testleri
node test.js --takvim    # önümüzdeki 14 günün bulmacaları (cevap içerir)
```

`net.json`, `engine.js` ya da `page.tmpl.html` değiştiğinde `assemble.py`'yi yeniden çalıştırıp `index.html`'i de commit et.

| Dosya | Ne işe yarar |
| --- | --- |
| `index.html` | Yayınlanan oyun; `assemble.py` üretir, elle düzenleme |
| `page.tmpl.html` | Arayüz şablonu (HTML, CSS, oyun mantığı) |
| `engine.js` | Rota motoru: Dijkstra, hat sırasıyla kısıtlı arama, günlük bulmaca seçimi |
| `net.json` | Derlenmiş ağ: istasyonlar, hat geometrisi, süreler, aktarmalar, kıyı çizgisi |
| `build_data.py` | `net.json`'u ham verilerden üreten betik (aşağıdaki nota bak) |
| `assemble.py` | `index.html`'i birleştirir |
| `test.js` | Bilinen rotalar ve bulmacalar için testler |
| `supabase.sql` | Oyuncu karşılaştırması için veritabanı kurulumu |
| `logo.svg` | Logo (sayfadaki logo bununla aynı) |
| `favicon.svg`, `apple-touch-icon.png` | Sekme simgesi ve ana ekran simgesi (logodan) |
| `scores.json` | Supabase adresi ve publishable key (senin oluşturduğun dosya, zip'te yok) |

`build_data.py` şu an ham verileri ayrı bir klasörden (`ext/`) okuyor ve o klasör repoda yok. Ağı güncellemek için giriş kısmını kendi OpenStreetMap (Overpass) sorgunla değiştirmen gerekiyor.

Günlük bulmaca, `page.tmpl.html` ve `test.js` içindeki `SEED` sabitinden ve tarihten üretilir; Randevu `R_SEED`'den. `SEED`'i, ağ verisini ya da bulmaca filtrelerini değiştirmek bütün geçmiş ve gelecek bulmacaları değiştirir. Pazar kuralı `RULES_FROM` tarihinden itibaren geçerli.

**Önemli:** `scores.json` yalnızca senin bilgisayarında durur. Zip'teki `index.html` karşılaştırma kapalı derlenmiştir; zip'i açtıktan sonra `python3 assemble.py`'yi her zaman çalıştır.

## Oyuncu karşılaştırması (isteğe bağlı)

Günün 5 turu bitince oyun, puanı o gün oynayan herkesin puanıyla karşılaştırır: "Bugün oynayanların %63'ünden daha iyi yaptın" ve puan dağılımı eğrisi. Bunun için puanların toplandığı küçük bir veritabanı gerekiyor; ücretsiz bir [Supabase](https://supabase.com) projesi yeterli. Ayar yapılmazsa bu bölüm görünmez, oyunun geri kalanı aynen çalışır.

1. supabase.com'da GitHub hesabınla giriş yap ve yeni bir proje aç. Bölge olarak Türkiye'ye yakın olan Frankfurt'u seç.
2. Panelde **SQL Editor**'ı aç, `supabase.sql` dosyasının içeriğini yapıştır ve **Run**'a bas. Bu, `scores` tablosunu, yalnızca puan eklemeye izin veren kuralı ve dağılımı döndüren fonksiyonu kurar. Dosya tekrar çalıştırılabilir: tablo zaten varsa Randevu için `game` sütununu ve ikinci dağılım fonksiyonunu ekler. Bu eklenmeden Randevu'nun karşılaştırması görünmez; günlük bulmacanınki etkilenmez.
3. Projenin adresini (`https://....supabase.co`) ve **publishable key**'ini (`sb_publishable_...` ile başlar) kopyala. İkisi de panelin üstündeki **Connect** düğmesinde ve proje ayarlarındaki API Keys sayfasında duruyor. `sb_secret_` ile başlayan anahtarı asla kullanma.
4. Repo klasöründe `scores.json` adında bir dosya oluştur:
   ```json
   {"url": "https://....supabase.co", "key": "sb_publishable_..."}
   ```
   `assemble.py` bu ayarları sayfaya yerleştirir. Dosya güncelleme zip'lerinde yer almadığı için zip'i açınca silinmez.
5. `python3 assemble.py`, `node test.js`, sonra commit ve push.

Publishable key sayfada herkese açık durur; bu normaldir, çünkü tabloda satır düzeyinde güvenlik açık ve anonim kullanıcı yalnızca bugünün puanını ekleyebilir, satırları okuyamaz. Her tarayıcı her gün tek puan gönderir. Kötü niyetli biri API'ye elle sahte puan gönderebilir; puanlar 0–500 aralığı ve 5'in katlarıyla sınırlı olduğu için etkisi sınırlı kalır.

## Veri kaynakları ve lisanslar

Kod MIT lisanslıdır (`LICENSE`). `net.json` içindeki veriler farklı lisanslara tabidir:

- İstasyon konumları, hat ve vapur geometrisi, merkezdeki kıyı çizgisi: © [OpenStreetMap katkıcıları](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). `net.json` bu nedenle ODbL altında paylaşılır.
- M12 istasyon konumları: İBB Açık Veri Portalı (İBB Açık Veri Lisansı).
- Merkez dışı kıyı çizgisi: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı).
- Harita altlığı (sokaklar, semt adları): [OpenFreeMap](https://openfreemap.org) üzerinden [OpenMapTiles](https://openmaptiles.org) vektör karoları, © OpenStreetMap katkıcıları. Karolar yüklenemezse oyun kendi kıyı çizgisi ve ilçe adlarıyla çalışır.
- Harita kütüphanesi: [MapLibre GL JS](https://maplibre.org) 4.7.1 (BSD-3), jsDelivr CDN'den yüklenir.
- Hat süreleri ve sefer aralıkları: Metro İstanbul, İETT ve Şehir Hatları'nın yayımladığı bilgiler. T6 Sirkeci–Kazlıçeşme: Ulaştırma ve Altyapı Bakanlığı'nın Şubat 2026 açıklaması (Sirkeci → Kazlıçeşme 17 dk, ters yön 25 dk, 25 dakikada bir sefer). T6, 17 Aralık 2026'dan itibaren oyunda.
- T2, F3, TF1, TF2 de 17 Aralık 2026'dan itibaren oyunda. TF1 (3,5 dk, 5 dakikada bir) ve TF2 (165 sn, saatte 18 sefer) yayımlanmış bilgilere dayanıyor; T2'nin uçtan uca süresi (12 dk, 15 dakikada bir) ve F3'ün süreleri tahmin. T3 Kadıköy–Moda tek yönlü halka olarak veride var ama ray yenileme çalışması nedeniyle 19 Ekim 2026'dan beri kapalı; açılınca `build_data.py` içinde `closed` kaldırılacak. B2 Halkalı–Bahçeşehir, seferlere 22 Haziran 2026'dan beri ara verildiği için eklenmedi.

Rotadle, Metro İstanbul, İETT, İBB ya da Şehir Hatları ile bağlantılı değildir.

## İlham

Berlin için yapılmış [Umsteigen](https://umsteigen.app/berlin).
