# Cloudy asomado hasta la cintura (sección «Nos gusta ayudarte» de la home) y su vídeo de saludo sin fondo.
#   1) public/mascota/mascota-cintura.webp: recorte de la foto original de la cabeza a las manos, con la línea de
#      corte a la altura de la cintura (y = 540 en la foto); imprime el RIG para Help/Mascot
#   2) public/mascota/cloudy-hola.webm (VP9 con alfa: Chrome, Firefox, Edge) y cloudy-hola.mov (HEVC con alfa:
#      Safari) a partir de assets/mascota/cloudy-hello.mp4, con el mismo encuadre. El vídeo empieza y acaba en la
#      misma postura que la foto (escala 0,9331), así que se puede fundir con el personaje que sigue al ratón.
# Uso (desde la raíz del repo): python3 tools/mascota/saludo.py   · necesita numpy, Pillow, cwebp y ffmpeg
import os, sys, json, subprocess, tempfile, glob
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from matte import matte, box_blur

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
# Medidas sobre la foto original (1376 × 768); las de cara, ojos y cabeza son las de recorte.py
FACE_C, FACE_R = (688.5, 266), (129, 86)
EYES, EYE_R = ((619.3, 266.7), (756.7, 266.7)), 15.5
HEAD_C, HEAD_R = (690, 245), (205, 165)
CLIP_Y = 540                        # cintura: por aquí pasa el borde de la franja azul
BOX = (360, 84, 1010, 612)          # recorte: cabe la mano levantada del saludo y las manos bajo la cintura
CENTER = (688, 450)                 # punto dentro del cuerpo
# Bajo la cintura solo se ven las manos (sobre el blanco); el cuerpo queda detrás del borde. Las manos van por
# delante del cuerpo y su lado interior (el pliegue con el cuerpo) está en x = 140 (izquierda) y x = 514 (derecha)
# del recorte. Como ahí mano y cuerpo se tocan, el lado interior de cada mano se rehace como reflejo del exterior
# (redondo y con su borde de pelo): queda una manopla simétrica. Lo de entre medias se oculta (en la web, con
# clip-path por x = 148 / 506, para no cortar el borde de pelo del reflejo; en el vídeo, además, quemado en el alfa).
# Si a un lado no hay mano colgando (lo que hay no llega a REACH), no se ve nada: es el borde del cuerpo (la mano
# izquierda, mientras saluda)
HAND_L, HAND_R = 140, 514
FUR = 8
REACH_L, REACH_R = 112, 545

def hands(fr, sx, sy, middle):
    """Manos bajo la cintura (en el recorte fr, RGBA uint8, a escala sx × sy de la foto). Lo de entre medias se borra:
    en el vídeo, entero; en la foto, salvo 6px bajo la cintura (el personaje sube hasta 5px al mirar arriba y no debe
    quedar hueco; lo tapa el clip-path). Si se dejara el cuerpo, el filtrado de la textura en WebGL lo arrastraría un
    píxel hasta el borde del clip-path y se vería una línea fina bajo cada mano."""
    ly, hl, hr, fur = round((CLIP_Y - Y0) * sy), round(HAND_L * sx), round(HAND_R * sx), round(FUR * sx)
    a = fr[ly:, :, 3]
    src = a.copy()
    a[0 if middle else round(6 * sy):, hl + fur:hr - fur] = 0
    W = src.shape[1]
    def mirror(x0, x1, side):
        # eje del reflejo: el centro del brazo en la cintura (así la mano conserva su anchura arriba)
        top = x0 + np.flatnonzero(src[0, x0:x1] > 128)
        ax = (top.min() + hl) / 2 if side == 'l' else (top.max() + hr) / 2
        xs = np.arange(int(np.ceil(ax)), hl + fur) if side == 'l' else np.arange(hr - fur, int(np.floor(ax)) + 1)
        m = np.clip(np.round(2 * ax - xs).astype(int), 0, W - 1)
        a[:, xs] = np.minimum(src[:, xs], src[:, m])
        # punta redonda: el reflejo deja una punta algo picuda; se suaviza el alfa de la mano (desenfoque leve y
        # contraste para que el borde siga igual de nítido)
        lo, hi = (0, hl + fur) if side == 'l' else (hr - fur, W)
        r = max(2, round(4 * sx))
        h = a[:, lo:hi].astype(np.float64) / 255
        h = np.clip((box_blur(h, r) - 0.5) * 1.6 + 0.5, 0, 1)
        a[:, lo:hi] = (h * 255).round().astype(np.uint8)
    # izquierda
    if not (src[:, :round(REACH_L * sx)] > 128).any(): a[:, :hl + fur] = 0
    else: mirror(0, hl, 'l')
    # derecha
    if not (src[:, round(REACH_R * sx):] > 128).any(): a[:, hr - fur:] = 0
    else: mirror(hr, W, 'r')
    return fr
S = 0.9331                          # escala del vídeo (1284 × 716) respecto a la foto

def far_mask(H, W, video):
    """Zonas seguro vacías (para el modelo del fondo). En el vídeo, la mano levantada llega a x ≈ 355."""
    yy, xx = np.mgrid[0:H, 0:W]
    return ((xx < 330) | (xx > 950) | (yy < 55)) if video else ((xx < 360) | (xx > 1020) | (yy < 60))

def rgba(F, a):
    return np.dstack([F.astype(np.uint8), (a * 255).round().astype(np.uint8)])

# ---------- 1) foto ----------
I = np.array(Image.open(os.path.join(ROOT, 'assets/mascota/mascota-original.jpg')).convert('RGB')).astype(np.float64)
F, a = matte(I, far_mask(*I.shape[:2], False), CENTER)
X0, Y0, X1, Y1 = BOX
img = Image.fromarray(hands(np.array(Image.fromarray(rgba(F, a), 'RGBA').crop(BOX)), 1, 1, False), 'RGBA')
P = lambda x, y: [round(x - X0, 1), round(y - Y0, 1)]
rig = {'size': [X1 - X0, Y1 - Y0], 'face': {'c': P(*FACE_C), 'r': list(FACE_R)}, 'head': {'c': P(*HEAD_C), 'r': list(HEAD_R)},
       'eyes': [P(*e) for e in EYES], 'eyeR': EYE_R, 'pivot': P(HEAD_C[0], CLIP_Y)}
with tempfile.TemporaryDirectory() as tmp:
    png = os.path.join(tmp, 'c.png'); img.save(png)
    subprocess.run(['cwebp', '-quiet', '-q', '90', '-alpha_q', '100', '-m', '6', png, '-o', os.path.join(ROOT, 'public/mascota/mascota-cintura.webp')], check=True)
print('mascota-cintura.webp', img.size, '· cintura en y =', CLIP_Y - Y0)
print('RIG =', json.dumps(rig))

# ---------- 2) vídeo ----------
vb = [round(v * S) for v in BOX]
vb[2] += (vb[2] - vb[0]) % 2; vb[3] += (vb[3] - vb[1]) % 2     # medidas pares (yuv420)
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(ROOT, 'assets/mascota/cloudy-hello.mp4'), '-an', os.path.join(tmp, 'f%03d.png')], check=True)
    files = sorted(glob.glob(os.path.join(tmp, 'f*.png')))
    os.makedirs(os.path.join(tmp, 'out'))
    for i, f in enumerate(files):
        V = np.array(Image.open(f).convert('RGB')).astype(np.float64)
        Fv, av = matte(V, far_mask(*V.shape[:2], True), (round(CENTER[0] * S), round(CENTER[1] * S)))
        fr = rgba(Fv, av)[vb[1]:vb[3], vb[0]:vb[2]].copy()
        hands(fr, fr.shape[1] / (X1 - X0), fr.shape[0] / (Y1 - Y0), True)
        Image.fromarray(fr, 'RGBA').save(os.path.join(tmp, 'out', f'{i:03d}.png'))
    print('fotogramas', len(files), 'recorte', vb, (vb[2] - vb[0], vb[3] - vb[1]))
    src = os.path.join(tmp, 'out', '%03d.png')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', '30', '-i', src, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p',
                    '-b:v', '0', '-crf', '30', '-row-mt', '1', '-deadline', 'good', '-auto-alt-ref', '0',
                    os.path.join(ROOT, 'public/mascota/cloudy-hola.webm')], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', '30', '-i', src, '-c:v', 'hevc_videotoolbox', '-allow_sw', '1',
                    '-alpha_quality', '0.9', '-q:v', '55', '-pix_fmt', 'bgra', '-tag:v', 'hvc1', '-movflags', '+faststart',
                    os.path.join(ROOT, 'public/mascota/cloudy-hola.mov')], check=True)
for n in ('cloudy-hola.webm', 'cloudy-hola.mov', 'mascota-cintura.webp'):
    print(n, os.path.getsize(os.path.join(ROOT, 'public/mascota', n)) // 1024, 'KB')
