"""Logolu yılbaşı ağacı yıldızı (3D baskı) - STL üretici.
Kullanım: python3 yildiz.py   ->  yildiz.stl
Tüm ölçüler mm. Yıldız sırtüstü (düz arka yüz tablada) basılır, destek gerekmez.
"""
import math, numpy as np, trimesh
from PIL import Image
from skimage import measure
from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely import affinity

# ---- AYARLAR -------------------------------------------------
R_OUT      = 55.0   # yıldız dış yarıçapı (toplam çap ~105 mm)
R_IN_RATIO = 0.45   # iç yarıçap oranı (büyük = daha tombul/dayanıklı kollar)
PLATE_T    = 8.0    # yıldız plaka kalınlığı
LOGO_H     = 1.6    # logonun plaka üstünde kabartma yüksekliği
LOGO_SIZE  = 38.0   # logo yüksekliği
BORE_D     = 9.0    # ağaç ucunun gireceği delik çapı (ağacına göre değiştir!)
SOCKET_W   = 17.0   # soket dış genişlik
SOCKET_H   = 17.0   # soket dış yükseklik (z)
SOCKET_LEN = 28.0   # soketin yıldızın çentiğinden aşağı uzunluğu
# --------------------------------------------------------------

def star_polygon(r_out, r_in):
    pts = []
    for i in range(10):
        a = math.radians(90 + i * 36)
        r = r_out if i % 2 == 0 else r_in
        pts.append((r * math.cos(a), r * math.sin(a)))
    return Polygon(pts)

def logo_polygon(path, height):
    im = np.array(Image.open(path).convert("L")).astype(float) / 255.0
    im = np.pad(im, 2, constant_values=1.0)
    solid = im < 0.5
    cs = measure.find_contours(solid.astype(float), 0.5)
    polys = []
    for c in cs:
        if len(c) < 8: continue
        p = Polygon([(x, -y) for y, x in c]).buffer(0)
        if p.area > 20: polys.append(p)
    # çift-tek kuralı (iç içe konturlar delik olur)
    res = None
    for p in sorted(polys, key=lambda p: -p.area):
        res = p if res is None else res.symmetric_difference(p)
    res = res.simplify(0.4)
    minx, miny, maxx, maxy = res.bounds
    s = height / (maxy - miny)
    res = affinity.scale(res, s, s, origin=(0, 0))
    minx, miny, maxx, maxy = res.bounds
    return affinity.translate(res, -(minx + maxx) / 2, -(miny + maxy) / 2)

def ext(poly, h, z0=0.0):
    geoms = poly.geoms if hasattr(poly, "geoms") else [poly]
    ms = []
    for g in geoms:
        m = trimesh.creation.extrude_polygon(g, h)
        m.apply_translation([0, 0, z0])
        ms.append(m)
    return trimesh.util.concatenate(ms)

def union(*ms):
    return trimesh.boolean.union(list(ms), engine="manifold")

star = star_polygon(R_OUT, R_OUT * R_IN_RATIO)
logo = affinity.translate(logo_polygon("logo.png", LOGO_SIZE), 0, 3.0)
assert star.buffer(-3).contains(logo), "logo yıldızdan taşıyor, LOGO_SIZE küçült"

body = ext(star, PLATE_T)
logo_m = ext(logo, LOGO_H, PLATE_T - 0.2)

# soket: yıldızın alt çentiğinden aşağı uzanan blok
y_notch = -R_OUT * R_IN_RATIO
y_top = y_notch + 3
sock = trimesh.creation.box([SOCKET_W, y_top - (y_notch - SOCKET_LEN), SOCKET_H])
sock.apply_translation([0, (y_top + y_notch - SOCKET_LEN) / 2, SOCKET_H / 2])

# gözyaşı (teardrop) kesitli delik: tepesi 45° -> desteksiz basılır
zc = SOCKET_H / 2
rr = BORE_D / 2
n = 48
prof = []
for k in range(n):
    a = 2 * math.pi * k / n
    x, z = rr * math.cos(a), rr * math.sin(a)
    prof.append((x, z))
tear = Polygon(prof).union(Polygon([(-rr * math.cos(math.radians(45)), rr * math.sin(math.radians(45))),
                                    (0, rr * math.sqrt(2)),
                                    (rr * math.cos(math.radians(45)), rr * math.sin(math.radians(45)))]))
bore_depth = SOCKET_LEN - 2

mesh = union(body, logo_m, sock)
# deliği ayrı kur (basit ve doğru yönlü)
tp = trimesh.creation.extrude_polygon(tear, bore_depth + 1)
tp.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
# şimdi: kesit x,z ; uzunluk y ekseninde [-(bore_depth+1), 0]
y_end = y_notch - SOCKET_LEN          # soket alt ucu
tp.apply_translation([0, y_end + bore_depth + 0.5, zc])
mesh = trimesh.boolean.difference([mesh, tp], engine="manifold")

mesh.export("yildiz.stl")
print("watertight:", mesh.is_watertight, "volume cm3: %.1f" % (mesh.volume / 1000))
print("boyut mm:", mesh.bounding_box.extents.round(1))
