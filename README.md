# Rotadle İstanbul

İstanbul toplu taşımasıyla günlük en hızlı rota bulmacası. Her gün herkes aynı iki istasyonu görür; amaç, aralarındaki en hızlı yolculuğun hat sırasını üç denemede bulmak.

*A daily Istanbul public-transport puzzle: guess the sequence of lines (metro, tram, Marmaray, Metrobüs, ferry) for the fastest trip between two stations, in three tries.*

**Oyna:** https://KULLANICI_ADIN.github.io/rotadle/ <!-- GitHub Pages açılınca kendi adresinle değiştir -->

## Nasıl oynanır

- Her gün herkes aynı 5 turu oynar; günün en yüksek puanı 500. Ayrıca rastgele 5 turluk serbest mod var.
- Her turda iki istasyon verilir. Hatları bineceğin sırayla seç, örneğin `M4 → Marmaray → M2`. Aktarma istasyonlarını oyun kendisi bulur.
- Çalışan her rota kabul edilir ve tur biter. Puan en hızlıya yakınlığa göre: 1 dakikaya kadar fark 100, daha yavaşsa (en hızlı süre ÷ senin süren)² × 100.
- Bağlanmayan rota yanlıştır: bir hak gider, 15 puan düşer. Her turda 3 hak var. Aynı rotayı tekrar denemek hak yemez.
- İpucu 10 puan götürür; pes etmek ya da atlamak turdan 0 puan alır.
- Harita tur bitene kadar hatları göstermez; bitince en hızlı rota çizilir.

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

`build_data.py` şu an ham verileri ayrı bir klasörden (`ext/`) okuyor ve o klasör repoda yok. Ağı güncellemek için giriş kısmını kendi OpenStreetMap (Overpass) sorgunla değiştirmen gerekiyor.

Günlük bulmaca, `page.tmpl.html` ve `test.js` içindeki `SEED` sabitinden ve tarihten üretilir. `SEED`'i, ağ verisini ya da bulmaca filtrelerini değiştirmek bütün geçmiş ve gelecek bulmacaları değiştirir.

## Veri kaynakları ve lisanslar

Kod MIT lisanslıdır (`LICENSE`). `net.json` içindeki veriler farklı lisanslara tabidir:

- İstasyon konumları, hat ve vapur geometrisi, merkezdeki kıyı çizgisi: © [OpenStreetMap katkıcıları](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). `net.json` bu nedenle ODbL altında paylaşılır.
- M12 istasyon konumları: İBB Açık Veri Portalı (İBB Açık Veri Lisansı).
- Merkez dışı kıyı çizgisi: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı).
- Harita altlığı (sokaklar, semt adları): [OpenFreeMap](https://openfreemap.org) üzerinden [OpenMapTiles](https://openmaptiles.org) vektör karoları, © OpenStreetMap katkıcıları. Karolar yüklenemezse oyun kendi kıyı çizgisi ve ilçe adlarıyla çalışır.
- Harita kütüphanesi: [MapLibre GL JS](https://maplibre.org) 4.7.1 (BSD-3), jsDelivr CDN'den yüklenir.
- Hat süreleri ve sefer aralıkları: Metro İstanbul, İETT ve Şehir Hatları'nın yayımladığı bilgiler.

Rotadle, Metro İstanbul, İETT, İBB ya da Şehir Hatları ile bağlantılı değildir.

## İlham

Berlin için yapılmış [Umsteigen](https://umsteigen.app/berlin).
