"""Logolu, kafesli 3D yılbaşı ağacı yıldızı - STL üretici.
Kullanım: python3 yildiz.py  ->  yildiz.stl  (+ onizleme.png)
Tüm ölçüler mm. Yıldız arka yüzü tablaya gelecek şekilde basılır, destek gerekmez.
"""
import math, numpy as np, trimesh
from PIL import Image
from skimage import measure
from shapely.geometry import Polygon, Point, box, MultiPolygon
from shapely.ops import unary_union, voronoi_diagram
from shapely import affinity
from shapely.geometry import MultiPoint

# ---- AYARLAR -------------------------------------------------
R_OUT, R_IN = 72.0, 30.0      # yıldız dış / iç yarıçap
Z_TIP, Z_VAL = 5.5, 2.8       # kol sırtı (uç) ve vadi kalınlığı -> açılı yüzeyler
Z_APEX     = 9.0              # merkez tepe yüksekliği
TIP_ROUND, VAL_ROUND = 3.0, 2.5   # uç ve iç köşe yuvarlama (mm)
BOSS_R_BOT, BOSS_R_TOP = 26.0, 19.5   # konik madalyon alt / üst yarıçapı
BOSS_H     = 13.0             # madalyon yüksekliği
LOGO_H     = 2.0              # logo kabartma yüksekliği
LOGO_SIZE  = 30.0             # logo boyu
RING_R, RING_W, RING_H = 18.0, 0.9, 1.0   # madalyon çerçeve halkası
RIM, RIB   = 3.0, 1.8         # kafes dış çerçeve ve kaburga kalınlığı
CELL_DIST  = 7.5              # kafes hücre büyüklüğü
CELL_ROUND = 1.1              # hücre köşe yuvarlama
BORE_D     = 8.0              # ağaç ucu delik çapı  <-- ağacına göre değiştir
WALL       = 1.8              # soket duvar kalınlığı
SOCKET_LEN = 32.0             # sapın yıldız çentiğinden aşağı uzunluğu
SEED       = 11
# --------------------------------------------------------------

def star_pts(r_out, r_in):
    return [((r_out if i % 2 == 0 else r_in) * math.cos(math.radians(90 + 36 * i)),
             (r_out if i % 2 == 0 else r_in) * math.sin(math.radians(90 + 36 * i))) for i in range(10)]

def logo_polygon(path, height):
    im = np.array(Image.open(path).convert("L")).astype(float) / 255.0
    im = np.pad(im, 2, constant_values=1.0)
    polys = []
    for c in measure.find_contours((im < 0.5).astype(float), 0.5):
        if len(c) < 8: continue
        p = Polygon([(x, -y) for y, x in c]).buffer(0)
        if p.area > 20: polys.append(p)
    res = None
    for p in sorted(polys, key=lambda p: -p.area):
        res = p if res is None else res.symmetric_difference(p)
    res = res.simplify(0.4)
    x0, y0, x1, y1 = res.bounds
    s = height / (y1 - y0)
    res = affinity.scale(res, s, s, origin=(0, 0))
    x0, y0, x1, y1 = res.bounds
    return affinity.translate(res, -(x0 + x1) / 2, -(y0 + y1) / 2)

def ext(poly, h, z0=0.0):
    geoms = poly.geoms if hasattr(poly, "geoms") else [poly]
    ms = []
    for g in geoms:
        if g.is_empty or g.area < 0.01: continue
        m = trimesh.creation.extrude_polygon(g, h); m.apply_translation([0, 0, z0]); ms.append(m)
    return trimesh.util.concatenate(ms)

def union(ms):  return trimesh.boolean.union(ms, engine="manifold")
def diff(a, b): return trimesh.boolean.difference([a, b], engine="manifold")

# ---- 1) açılı (faceted) yıldız gövdesi ----------------------------
P = star_pts(R_OUT, R_IN)
V = [(0, 0, 0), (0, 0, Z_APEX)]
for i, (x, y) in enumerate(P): V.append((x, y, 0))
for i, (x, y) in enumerate(P): V.append((x, y, Z_TIP if i % 2 == 0 else Z_VAL))
F = []
for i in range(10):
    j = (i + 1) % 10
    b0, b1, t0, t1 = 2 + i, 2 + j, 12 + i, 12 + j
    F += [(0, b1, b0), (1, t0, t1), (b0, b1, t1), (b0, t1, t0)]
body = trimesh.Trimesh(V, F, process=True)
trimesh.repair.fix_normals(body)
assert body.is_watertight

star2d = Polygon(P).buffer(-TIP_ROUND).buffer(TIP_ROUND).buffer(VAL_ROUND).buffer(-VAL_ROUND)
body = trimesh.boolean.intersection([body, ext(star2d, 40, -5)], engine="manifold")
boss = trimesh.creation.cone(1, 1)  # yer tutucu
prof = [(0, 0), (BOSS_R_BOT, 0), (BOSS_R_TOP + 1.2, BOSS_H - 1.2), (BOSS_R_TOP, BOSS_H), (0, BOSS_H)]
boss = trimesh.creation.revolve(prof, sections=120)
BOSS_R = BOSS_R_BOT
boss = trimesh.boolean.intersection([boss, ext(star2d, 40, -5)], engine="manifold")
logo = logo_polygon("logo.png", LOGO_SIZE)
assert Point(0, 0).buffer(RING_R - 1.2).contains(logo), "logo halkaya sığmıyor, LOGO_SIZE küçült"
logo_m = ext(logo, LOGO_H, BOSS_H - 0.3)
ring = ext(Point(0, 0).buffer(RING_R + RING_W / 2, 120).difference(Point(0, 0).buffer(RING_R - RING_W / 2, 120)), RING_H, BOSS_H - 0.3)

# ---- 2) Voronoi kafes (sadece kollarda) -----------------------------
rng = np.random.default_rng(SEED)
zone = star2d.buffer(-RIM).difference(Point(0, 0).buffer(BOSS_R + RIB))
zone = zone.difference(box(-(10 + RIM), -R_OUT, 10 + RIM, -R_IN * 0.4))  # sap bölgesi korunur
seeds = []
minx, miny, maxx, maxy = zone.bounds
for _ in range(40000):
    p = Point(rng.uniform(minx, maxx), rng.uniform(miny, maxy))
    if zone.contains(p) and all(math.hypot(p.x - s[0], p.y - s[1]) > CELL_DIST for s in seeds):
        seeds.append((p.x, p.y))
def cells_of(pts):
    v = voronoi_diagram(MultiPoint(pts), envelope=star2d.buffer(40))
    out = []
    for p in pts:
        for cell in v.geoms:
            if cell.contains(Point(p)):
                out.append(cell.intersection(zone)); break
    return out
for _ in range(8):                      # Lloyd gevşetme: hücreler eşitlenir
    new = []
    for p, c in zip(seeds, cells_of(seeds)):
        new.append((c.centroid.x, c.centroid.y) if (not c.is_empty and c.area > 1) else p)
    seeds = new
cuts = []
for c in cells_of(seeds):
    c = c.buffer(-RIB / 2, join_style="mitre").buffer(-CELL_ROUND).buffer(CELL_ROUND)
    for g in (c.geoms if hasattr(c, "geoms") else [c]):
        if g.area > 12: cuts.append(g.simplify(0.1))
cut_mesh_poly = unary_union(cuts)
cut_mesh = ext(cut_mesh_poly, 40, -5)
print("kafes hücresi:", len(cuts))

mesh = union([body, boss])
mesh = diff(mesh, cut_mesh)
mesh = union([mesh, logo_m, ring])

# ---- 3) sap / soket (teardrop delik -> desteksiz) -----------------------
rr = BORE_D / 2
def teardrop(r):
    c = Point(0, 0).buffer(r, 64)
    k = r / math.sqrt(2)
    return c.union(Polygon([(-k, k), (0, r * math.sqrt(2)), (k, k)])).buffer(0).simplify(0.02)
zc = WALL + rr
outer2d = affinity.translate(teardrop(rr + WALL), 0, zc).union(box(-(rr + WALL), 0, rr + WALL, zc)).buffer(0).simplify(0.02)
y_notch = -R_IN
y_end = y_notch - SOCKET_LEN
def along_y(poly2d, y0, y1):          # (x,z) kesitini y ekseni boyunca uzat
    m = trimesh.creation.extrude_polygon(poly2d, y1 - y0)
    m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    m.apply_translation([0, y1, 0])
    return m
collar2d = affinity.translate(teardrop(rr + WALL + 1.3), 0, zc).union(box(-(rr + WALL + 1.3), 0, rr + WALL + 1.3, zc)).buffer(0).simplify(0.02)
sock = union([along_y(outer2d, y_end, -(BOSS_R - 3)), along_y(collar2d, y_end, y_end + 4.0)])
bore = along_y(affinity.translate(teardrop(rr), 0, zc), y_end - 1, y_end + SOCKET_LEN - 3)
mesh = union([mesh, sock])
mesh = diff(mesh, bore)

mesh.export("yildiz.stl")
print("watertight:", mesh.is_watertight, "| hacim cm3: %.1f" % (mesh.volume / 1000), "| boyut:", mesh.bounding_box.extents.round(1))
