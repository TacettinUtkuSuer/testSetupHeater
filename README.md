# Isıtıcı Yerleşim Aracı

Silindir kovana giren, 3 fazlı, U bükümlü boru ısıtıcının bacak ve terminal yerleşimini
**üretilebilirlik** açısından tarayan statik web aracı. Büküm yarıçapı, bacak boşlukları,
kovana sığma ve terminal kaynak erişimi kontrol edilir. Güç ve termal hesap kapsam dışıdır.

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
js/core.js        saf hesap (tarama, kısıtlar, sıralama)
js/draw.js        SVG üstten görünüş
js/ui.js          girdiler, tablo, URL/localStorage, dışa aktarım
tests/core.test.js
reference/        Python referans scripti (eklenecek)
```

## Notlar

- **D_p eşitlik kuralı:** s_uç değerleri 1e-6 mm toleransla karşılaştırılır; eşitlikte küçük D_p tutulur.
  Ayrıntı: `reference/README.md`.
- **Büküm uçları:** N > 2'de seri bacaklar arasındaki bükümler sırayla karşı uçta ve flanş ucunda kalır.
  Çizimde karşı uçtakiler kesikli, flanş ucundakiler düz çizilir.
- **CSV:** Türkçe Excel ile doğrudan açılsın diye `;` ayraç, ondalık virgül ve UTF-8 BOM kullanılır.
