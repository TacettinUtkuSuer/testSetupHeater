# Isıtıcı Yerleşim Aracı – İsterler

## Amaç ve kapsam

Silindir kovana giren, 3 fazlı, U bükümlü boru ısıtıcının bacak ve terminal yerleşimini üretilebilirlik açısından tarayan, tarayıcıda çalışan statik bir web aracı.

- Kapsam: yalnızca geometri ve üretilebilirlik (büküm yarıçapı, boşluklar, terminal kaynak erişimi).
- Kapsam dışı: güç, yüzey yükü, direnç, termal hesap.
- Geometri varsayımı: bütün bacaklar tek bir daire (D_p) üzerinde, U bükümler kovanın bir ucunda, terminaller diğer ucunda.
- Referans: mevcut Python scripti `isitici_tarama.py`; web aracı aynı sonucu vermeli.

## Teknoloji ve yayın

Tek sayfa, build adımı olmayan statik site; GitHub Pages'ten doğrudan yayınlanır.

- Saf HTML + CSS + vanilla JavaScript (ES modules). Framework ve npm bağımlılığı yok.
- Çizim SVG ile, kütüphanesiz.
- Harici CDN zorunlu değil; şirket ağında ve internetsiz çalışmalı.
- Hesap çekirdeği arayüzden ayrı modülde (`core.js`): yan etkisiz, saf fonksiyonlar, test edilebilir.
- Sunucu yok; bütün veri tarayıcıda kalır.

## Girdiler

Bütün uzunluklar mm. Varsayılanlar referans scriptteki değerlerdir.

| Parametre | Sembol | Birim | Varsayılan | Doğrulama |
| --- | --- | --- | --- | --- |
| Kovan iç çapı | D_k | mm | 120 | > d + 2·g_w |
| Boru dış çapı | d | mm | 8.5 | > 0 |
| Boru – kovan duvarı boşluğu | g_w | mm | 2 | ≥ 0 |
| Komşu bacaklar arası min boşluk | g_min | mm | 1 | ≥ 0 |
| Min büküm oranı | k_min | – | 1.5 | Üretici değeri |
| Min terminal merkez mesafesi | s_kaynak | mm | 15 | Kaynak erişimi |
| Büküm kalıbı yarıçapları | R | mm | 12, 14, 16, 18, 20, 25 | Virgüllü liste |
| Eleman sayıları | m | adet | 3, 6 | 3'ün katı |
| Pass sayıları | N | adet | 2, 4, 6 | Çift; tek girilirse uyarı |
| D_p tarama adımı | ΔD_p | mm | 0.5 | > 0 |

Geçersiz girdi alanın yanında kırmızı mesajla gösterilir ve hesap çalışmaz.

## Geometri ve kısıt hesapları

Her (m, N, R) kombinasyonu için D_p taranır, kısıtları geçenler arasından en büyük terminal mesafesini veren D_p seçilir.

- D_p tarama aralığı: `2R < D_p ≤ D_p,max = D_k − d − 2·g_w`
- Aynı elemanın komşu iki bacağı arasındaki açı: `θ = 2·arcsin(2R / D_p)`
- Elemanlar arası açı: `θ_ara = (2π − m·(N−1)·θ) / m`
- Bacak açıları: eleman j için N bacak θ aralıkla, sonra θ_ara boşluk, sonraki eleman.
  Konum: `x = (D_p/2)·cos φ`, `y = (D_p/2)·sin φ`
- Terminaller her elemanın ilk ve son bacağıdır (toplam 2m). `s_uç = min ‖p_i − p_j‖` (tüm terminal çiftleri).

| Kısıt | Koşul | Elenme sebebi metni |
| --- | --- | --- |
| Büküm oranı | R ≥ k_min · d | R/d düşük |
| U büküm sığar | 2R < D_p | Büküm daireye sığmıyor |
| Bacak boşluğu | 2R ≥ d + g_min | Bacaklar çakışıyor |
| Daire kapanır | θ_ara ≥ θ | Elemanlar sığmıyor |
| Kaynak erişimi | s_uç ≥ s_kaynak | Terminaller yakın |
| Uçlar aynı tarafta | N çift | Tek pass sayısı |

Sıralama: önce s_uç azalan, eşitlikte R/d azalan. Faz ataması: eleman j → faz (j mod 3) + 1.

## Çıktılar ve görselleştirme

**Sonuç tablosu**

- Kolonlar: m, N, R (mm), D_p (mm), s_uç (mm), R/d, elemanlar arası terminal mesafesi (mm), durum.
- Varsayılan görünüm yalnızca geçen adaylar. "Elenenleri göster" seçeneğiyle her kombinasyon elenme sebebiyle listelenir.
- Kolon başlığına tıklayınca sıralama değişir.

**Üstten görünüş (SVG)**

- Kovan iç dairesi ve D_p dairesi (kesikli).
- Bacaklar boru çapında daire; faz rengi L1 / L2 / L3.
- Terminaller dolu, diğer bacaklar soluk.
- U bükümler karşı uçta olduğu için bacak çiftleri arasında kesikli yay.
- En yakın iki terminal arasında ölçü çizgisi ve değeri.
- Tablodan satır seçilince çizim güncellenir.

**Dışa aktarım:** sonuç tablosu CSV; çizim SVG ve PNG; parametreler JSON (kaydet / yükle).

## Arayüz isterleri

Tek ekran: solda girdiler, sağda üstte çizim, altta sonuç tablosu.

- Arayüz dili Türkçe, birim mm sabit.
- Girdi değişince hesap otomatik yenilenir (200 ms gecikmeyle).
- Parametreler URL hash'ine yazılır; link paylaşılınca aynı senaryo açılır.
- Son kullanılan parametreler localStorage'da tutulur (erişim hatası try/catch ile yutulur).
- "Varsayılanlara dön" butonu.
- Uygun aday yoksa: en çok eleme yapan kısıt ve kaç adayı elediği gösterilir.
- Dar ekranda paneller alt alta dizilir.

## Kabul kriterleri ve test

Varsayılan girdilerle araç, Python referansıyla ±0.1 mm içinde aynı 5 adayı vermeli.
Tarama ızgarası: D_p = 2R + 1'den başlayıp 0.5 mm adımla D_p,max'a kadar. s_uç eşitse küçük D_p tutulur.

| m | N | R (mm) | D_p (mm) | s_uç (mm) | R/d |
| --- | --- | --- | --- | --- | --- |
| 3 | 2 | 25 | 101.5 | 50.0 | 2.94 |
| 3 | 2 | 20 | 81.0 | 40.0 | 2.35 |
| 3 | 2 | 18 | 103.0 | 36.0 | 2.12 |
| 3 | 2 | 16 | 67.0 | 32.0 | 1.88 |
| 3 | 2 | 14 | 64.0 | 28.0 | 1.65 |

> **Uygulama notu (D_p sütunu):** N = 2'de s_uç, uygun her D_p'de tam 2R'dir, bu yüzden D_p seçimi
> yalnızca eşitlik kuralına kalır. Yukarıdaki D_p değerleri float gürültüsüyle seçilmiş görünüyor.
> Araç "s_uç eşitse küçük D_p" kuralını 1e-6 mm toleransla uygular ve D_p = 4R verir (100, 80, 72, 64, 56).
> m, N, R, s_uç ve R/d birebir aynı. Tablodaki D_p değerleri de bütün kısıtları geçiyor; bu, testte doğrulanıyor.

- [x] Aday listesi (m, N, R, s_uç, R/d) birebir üretiliyor.
- [x] `core.js` için birim testleri `node --test` ile geçiyor.
- [x] Varsayılan tarama 1 saniyenin altında bitiyor (~30 ms).
- [x] Build gerektirmiyor; harici kaynak yok.
- [x] CSV, SVG, PNG ve JSON dışa aktarımları dosya üretiyor.
- [x] Paylaşılan URL aynı parametreleri açıyor.

## Sürüm 2 – Otomatik yerleşim (kullanıcı geri bildirimi)

- Delik deseni serbest; araç bulur. Bacaklar tek daire yerine kesiti dolduran ızgarada.
- Büküm R'leri karışık kullanılabilir. Bacak sayısı serbest (çift). Eleman sayısı 3'ün katı.
- Önemli olan: dışarı çıkan uçlar arası mesafe (s_kaynak) ve 3B girişim olmaması.
  Kovan içindeki bükümlerin birbirine yakınlığı önemli değil; üstten geçebilirler.
- Renkler faz: L1/L2/L3.

Sonraki sürüm için açık bırakılanlar: terminallerin eksenel kademelenmesi (farklı uç boyları), helis geometri, 3D önizleme.
