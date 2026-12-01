# Isıtıcı Yerleşim Aracı

Silindir kovana giren, 3 fazlı, U bükümlü boru ısıtıcının bacak ve terminal yerleşimini
**üretilebilirlik** açısından bulan statik web aracı. Güç ve termal hesap kapsam dışıdır.

İki sayfa var:

- **Otomatik yerleşim** (`index.html`): kısıtları girersiniz; araç bacakları kovan kesitine
  (altıgen ya da kare dizilim) yerleştirir, elemanlara böler, bükümleri 3B çakışmasız dizer ve
  dışarı çıkan uçlar arasındaki en küçük mesafeyi en büyük yapar.
- **Tek daire taraması** (`tek-daire.html`): bütün bacaklar tek bir daire üzerinde; ilk sürüm.

## Otomatik yerleşim nasıl çalışır

1. Bacak merkezleri bir ızgaranın noktalarıdır. Izgara adımı p ≥ d + g_min, böylece bacaklar
   birbirine değmez; noktalar kovan duvarından g_w içeride kalır.
2. Bir eleman N noktadan geçen bir yoldur. Ardışık iki bacak arasında U büküm vardır ve
   merkez mesafesi tam 2R'dir (R, girilen kalıplardan biri; karışık olabilir).
3. Bükümler sırayla karşı uçta (1-2, 3-4, …) ve flanş tarafında (2-3, 4-5, …) kalır.
   Terminaller (ilk ve son bacak) flanştan çıkar.
4. **3B girişim:** Aynı uçta üstten bakınca birbirine d + g_min'den yaklaşan bükümler farklı
   katlara konur. Bir büküm başka bir bacağın üstünden geçiyorsa o bacak daha kısa kalır.
   Flanş tarafındaki bir büküm hiçbir terminalin üstünden geçemez. Kat sırası döngüye
   giriyorsa yerleşim elenir. Her kat, altındaki büküm R + d + g_min kadar uzun bırakılır.
5. Arama: her ızgarada kısa bir ön tarama, en iyi birkaç ızgarada 3B kontrollü benzetimli
   tavlama. Tohumlu rastgelelik: aynı girdi + aynı tohum = aynı sonuç.
6. Fazlar, terminal çiftlerinin açısına göre sırayla L1, L2, L3 dağıtılır.

Çıktılar: sonuç tablosu (CSV), flanş ucu ve karşı uç çizimi (SVG/PNG), bacak koordinatları
(flanş delikleri için CSV), büküm listesi (R, kat, ek boy; CSV), parametreler (JSON).

İsterler: [ISTERLER.md](ISTERLER.md)

## Çalıştırma

Build adımı yok. ES modülleri `file://` üzerinden açılmadığı için yerelde basit bir sunucu gerekir:

```bash
python3 -m http.server 8000
```

Ardından `http://localhost:8000` adresini açın. Harici kaynak (CDN, font) kullanılmaz; internetsiz çalışır.

## Test

```bash
node --test
```

## Yayın (GitHub Pages)

Settings → Pages → Source: *Deploy from a branch* → Branch `main`, klasör `/ (root)`.

## Yapı

```
index.html
css/style.css
index.html          otomatik yerleşim
tek-daire.html      tek daire taraması
js/auto-core.js     otomatik yerleşim: ızgara, 3B girişim, tavlama (saf)
js/auto-worker.js   aramayı arka planda paralel çalıştırır
js/auto-draw.js     otomatik yerleşim SVG çizimi
js/auto-ui.js       otomatik yerleşim arayüzü
js/core.js          tek daire: tarama, kısıtlar, sıralama (saf)
js/draw.js          tek daire SVG çizimi
js/ui.js            tek daire arayüzü
tests/
reference/        Python referans scripti (eklenecek)
```

## Notlar

- **D_p eşitlik kuralı:** s_uç değerleri 1e-6 mm toleransla karşılaştırılır; eşitlikte küçük D_p tutulur.
  Ayrıntı: `reference/README.md`.
- **Büküm uçları:** N > 2'de seri bacaklar arasındaki bükümler sırayla karşı uçta ve flanş ucunda kalır.
  Çizimde karşı uçtakiler kesikli, flanş ucundakiler düz çizilir.
- **CSV:** Türkçe Excel ile doğrudan açılsın diye `;` ayraç, ondalık virgül ve UTF-8 BOM kullanılır.
