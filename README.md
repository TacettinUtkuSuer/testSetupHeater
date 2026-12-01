# Isıtıcı Yerleşim Aracı

Silindir kovana giren, 3 fazlı, U bükümlü boru ısıtıcının bacak ve terminal yerleşimini
**üretilebilirlik** açısından bulan statik web aracı. Güç ve termal hesap kapsam dışıdır.

İki sayfa var:

- **Otomatik yerleşim** (`index.html`): kovana en çok rezistansı 120° simetrik yerleştirir.
- **Tek daire taraması** (`tek-daire.html`): bütün bacaklar tek bir daire üzerinde; ilk sürüm.

## Otomatik yerleşim

**Girdiler:** kovan iç çapı, rezistans boru çapı, min büküm yarıçapı, rezistans başına büküm
sayısı (1 = U, 3 = W …), faz başına en fazla rezistans tipi, faz uçları arası min mesafe, üst
üste binen büküme izin verilip verilmeyeceği. Duvar boşluğu, borular arası boşluk ve tohum
"Gelişmiş" altında.

**Rezistans tipi:** bükümlerin R'leri ve aralarındaki açılar (aynı büküm programı); döndürme,
ayna ve ters çevirme aynı tip sayılır. Arama, var olan bir rezistansı ızgarada döndürüp
aynalayarak kopyalar; böylece az tiple sıkı ve düzenli yerleşim bulur.

**Nasıl çalışır**

1. Bacak delikleri altıgen ızgarada. Izgara merkezi 120° dönmeye göre simetrik seçilir.
2. L1 rezistansları seçilir; L2 ve L3 bunların 120° ve 240° döndürülmüş kopyalarıdır.
   Rezistans sayısı her zaman 3'ün katı, fazlar geometrik olarak simetriktir.
3. Bir rezistansın ardışık iki bacağı arası 2R; R ≥ min büküm yarıçapı ve ızgaradaki en kısa
   iki uygun mesafeden biri (bükümler kısa kalsın). Bükümler sırayla karşı uçta ve flanş
   tarafında kalır; faz uçları (ilk ve son bacak) flanştan çıkar.
4. Sert kısıtlar: kovana sığma, borular arası boşluk, faz uçları arası ≥ min mesafe,
   3B çarpışma yok (aynı uçta kesişen bükümler farklı katta; büküm başka bacağın üstünden
   geçiyorsa o bacak kısa kalır; flanş tarafındaki büküm faz ucunun üstünden geçemez).
5. **Puan** = 1000 × rezistans sayısı − 10 × üst üste binen büküm çifti − 5 × (tip sayısı − 1)
   − 2 × düzensizlik + 0,01 × faz uçları arası (mm). Düzensizlik: bükümlerin kaç farklı yöne baktığı.
6. Arama (`js/sym-search.js`):
   - **Ön tarama:** her ızgarada kısa benzetimli tavlama.
   - **Eksiksiz boşluk doldurma:** izin verilen her şekil × her nokta × 12 yönelim (6 dönme ×
     ayna) denenir; kısıtları geçen en iyi yerleşim eklenir, sığan kalmayana kadar.
   - **Yer açıp yeniden doldurma (LNS):** bir bölgeden 1–4 rezistans çıkarılır, bölge eksiksiz
     yeniden doldurulur; puan artarsa tutulur.
   - **Kesin çözücü:** kullanılan tiplerle bütün yerleşimler listelenir, ikili uyumsuzluklar
     çıkarılır, "çakışmayan en çok rezistans" dal-sınır ile çözülür. Süresinde biterse sonuç o
     dizilim ve tiplerde kanıtlı en çok sayıdır (tabloda ✓).
   - **Optimizasyonu sürdür:** her turda en iyilerden LNS, yeni ızgaralarda kesin çözücü ve
     farklı rastgele başlangıçlar (yeni tohum); siz durdurana kadar.
   - **İnce ızgara** (Gelişmiş): bacaklar ızgara noktalarının arasına da konabilir; boşluk ayrıca
     denetlenir. Daha yavaş.
   - **"Burası neden boş?":** çizimde bir yere tıklayınca araç oradan geçen her yerleşimi dener;
     sığıyorsa "Ekle" ile eklenir, sığmıyorsa engelleyen kısıtı (çarpışan rezistans, faz ucu
     mesafesi, 3B çakışma, tip sınırı) yazar.
7. "Seçenekler" tablosu her rezistans sayısı için en iyi yerleşimi gösterir: rezistans
   sayısı arttıkça üst üste binme artar, seçim kullanıcınındır.

Çıktılar: seçenek tablosu (CSV), flanş ucu ve karşı uç çizimi (SVG/PNG), delik/bacak
koordinatları (CSV), büküm listesi (R, kat, ek boy; CSV), parametreler (JSON).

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
index.html          otomatik yerleşim (120° simetrik)
tek-daire.html      tek daire taraması
js/sym-core.js      simetrik yerleşim: ızgara, puan, tavlama (saf)
js/sym-search.js    boşluk doldurma, LNS, kesin çözücü, teşhis (saf)
js/sym-worker.js    aramayı arka planda paralel çalıştırır
js/sym-ui.js        otomatik yerleşim arayüzü
js/auto-core.js     ortak: ızgara noktaları, 3B girişim analizi (saf)
js/auto-draw.js     yerleşim SVG çizimi (flanş ucu / karşı uç)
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
