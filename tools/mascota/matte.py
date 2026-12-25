# Recorte (alfa) de Cloudy sobre el fondo gris claro de sus fotos y vídeos. Mismo método que recorte.py, pero en
# funciones y sin bucles en Python (para poder pasar los 120 fotogramas del vídeo del saludo):
#   1) fondo gris modelado con un polinomio cuadrático ajustado a las zonas vacías
#   2) máscara por crominancia menta (G y B por encima de R) o diferencia con el fondo; se queda la mancha que
#      contiene el centro del cuerpo y se rellenan los huecos (cara, ojos)
#   3) alfa suave en la franja del borde (pelo) y color del pelo cercano en la parte semitransparente
# Uso: from matte import matte; rgb, alpha = matte(I, far)   (I: float64 H×W×3; far: zonas seguro vacías)
import numpy as np


def background(I, far):
    H, W = I.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    sel = far.copy()
    sel[::3, :] = False  # submuestreo: basta con una parte
    norm = np.array([1, W, H, W * W, H * H, W * H])
    Xd = np.stack([np.ones(sel.sum()), xx[sel], yy[sel], xx[sel] ** 2, yy[sel] ** 2, xx[sel] * yy[sel]], 1) / norm
    Xa = np.stack([np.ones(H * W), xx.ravel(), yy.ravel(), xx.ravel() ** 2, yy.ravel() ** 2, (xx * yy).ravel()], 1) / norm
    B = np.zeros_like(I)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(Xd, I[..., c][sel], rcond=None)
        B[..., c] = (Xa @ coef).reshape(H, W)
    return B


def shift_or(m, r):
    """Dilatación con un disco de radio r."""
    H, W = m.shape
    out = m.copy()
    ky, kx = np.mgrid[-r:r + 1, -r:r + 1]
    k = (ky ** 2 + kx ** 2) <= r * r
    for dy, dx in zip(ky[k], kx[k]):
        if dy == 0 and dx == 0:
            continue
        out[max(0, dy):H + min(0, dy), max(0, dx):W + min(0, dx)] |= m[max(0, -dy):H + min(0, -dy), max(0, -dx):W + min(0, -dx)]
    return out


def erode(m, r):
    return ~shift_or(~m, r)


def grow(seed, mask):
    """Reconstrucción geodésica: todo lo de `mask` conectado (4-vecinos) con `seed`."""
    cur = seed & mask
    while True:
        nxt = cur.copy()
        nxt[1:] |= cur[:-1]; nxt[:-1] |= cur[1:]; nxt[:, 1:] |= cur[:, :-1]; nxt[:, :-1] |= cur[:, 1:]
        nxt &= mask
        if (nxt == cur).all():
            return cur
        cur = nxt


def half_grow(seed, mask):
    """grow() a media resolución (rápido) y vuelta a la completa, ajustado a la máscara."""
    s2, m2 = seed[::2, ::2], mask[::2, ::2]
    g = grow(s2, m2)
    up = np.repeat(np.repeat(g, 2, 0), 2, 1)[:mask.shape[0], :mask.shape[1]]
    return shift_or(up, 1) & mask


def box_blur(a, r):
    k = 2 * r + 1
    p = np.pad(a, r, mode='edge'); c = p.cumsum(0).cumsum(1); c = np.pad(c, ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def matte(I, far, center):
    """I: imagen float (H×W×3); far: máscara de fondo seguro; center: (x, y) dentro del cuerpo."""
    H, W = I.shape[:2]
    B = background(I, far)
    chroma = lambda X: (X[..., 1] + X[..., 2]) / 2 - X[..., 0]
    ch = chroma(I) - chroma(B)
    diff = np.sqrt(((I - B) ** 2).sum(2))
    rough = (ch > 9) | (diff > 28)
    seed = np.zeros((H, W), bool); cx, cy = center; seed[cy - 3:cy + 4, cx - 3:cx + 4] = True
    body = half_grow(seed, rough)
    # huecos (cara, ojos): lo que no se alcanza desde el borde sin pasar por el cuerpo
    border = np.zeros((H, W), bool); border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
    outside = half_grow(border & ~body, ~body)
    solid = ~outside
    inner = erode(solid, 7)
    outer = shift_or(solid, 6)
    fur = inner & (ch > 8)
    chF = box_blur(np.where(fur, ch, 0), 14) / np.maximum(box_blur(fur.astype(float), 14), 1e-3)
    chF = np.where(chF < 10, 22, chF)
    a_ch = np.clip(ch / chF, 0, 1)
    dF = box_blur(np.where(inner, diff, 0), 14) / np.maximum(box_blur(inner.astype(float), 14), 1e-3)
    a_df = np.clip(diff / np.maximum(dF, 20), 0, 1)
    alpha = np.maximum(a_ch, a_df)
    alpha = np.where(inner, 1.0, np.where(outer, alpha, 0.0))
    alpha = np.clip((box_blur(alpha, 1) - 0.04) / 0.9, 0, 1)
    a3 = alpha[..., None]
    F = np.where(a3 > 0.08, (I - (1 - a3) * B) / np.maximum(a3, 1e-3), I)
    furcol = np.stack([box_blur(np.where(inner, I[..., c], 0), 16) / np.maximum(box_blur(inner.astype(float), 16), 1e-3) for c in range(3)], -1)
    t = np.clip((a3 - 0.55) / 0.4, 0, 1); t = t * t * (3 - 2 * t)
    F = np.clip(furcol * (1 - t) + F * t, 0, 255)
    return F, alpha
