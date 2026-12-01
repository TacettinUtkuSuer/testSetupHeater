# Referans

`isitici_tarama.py` (Python referans scripti) buraya konulmalı. Henüz eklenmedi.

Script eklendiğinde karşılaştırılması gereken nokta: varsayılan girdilerle N = 2 için
s_uç, uygun her D_p'de tam 2R'ye eşittir (aynı elemanın iki ucu). Bu yüzden seçilen D_p
yalnızca eşitlik kuralına kalır. Web aracı s_uç'u 1e-6 mm toleransla karşılaştırıp en küçük
D_p'yi tutar (D_p = 4R, 6 bacak eşit aralıklı). İsterlerdeki tabloda görülen D_p değerleri
(101.5, 81, 103, 67, 64) kayan nokta gürültüsüyle seçilmiş gibi görünüyor; bu değerler de
bütün kısıtları geçiyor ve aynı s_uç'u veriyor (bkz. `tests/core.test.js`).
