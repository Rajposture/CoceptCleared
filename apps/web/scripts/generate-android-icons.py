"""
Generates all Android launcher icons (standard, round, adaptive foreground) and branded
splash screens from the official ConceptCleared website favicon (`apps/web/public/icon-512.png`).
"""
from pathlib import Path
from PIL import Image, ImageDraw

WEB_ROOT = Path(__file__).resolve().parent.parent
SOURCE_ICON = WEB_ROOT / "public" / "icon-512.png"
RES_DIR = WEB_ROOT / "android" / "app" / "src" / "main" / "res"

if not SOURCE_ICON.exists():
    raise FileNotFoundError(f"Website favicon not found at {SOURCE_ICON}")

src_rgba = Image.open(SOURCE_ICON).convert("RGBA")

# Trim outer transparent margin so the blue ConceptCleared emblem fills icons crisply
bbox = src_rgba.getbbox()
trimmed = src_rgba.crop(bbox) if bbox else src_rgba

# Standard legacy & round launcher sizes (dp * density)
MIPMAP_SIZES = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}


def make_square_icon(size: int, padding_ratio: float = 0.06, bg_color=(255, 255, 255, 0)) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), bg_color)
    inner = max(1, int(round(size * (1.0 - 2 * padding_ratio))))
    icon = trimmed.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.alpha_composite(icon, (offset, offset))
    return canvas


def make_round_icon(size: int) -> Image.Image:
    base = make_square_icon(size, padding_ratio=0.05, bg_color=(255, 255, 255, 255))
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    return out


def make_adaptive_foreground(size: int) -> Image.Image:
    # Android Adaptive Icon safe zone is the center 66dp of 108dp (~61%); 62% keeps rounded corners unclipped
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = max(1, int(round(size * 0.62)))
    icon = trimmed.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.alpha_composite(icon, (offset, offset))
    return canvas


def make_splash(width: int, height: int) -> Image.Image:
    # Clean deep slate brand backdrop matching capacitor.config.json (#030712)
    canvas = Image.new("RGBA", (width, height), (3, 7, 18, 255))
    min_dim = min(width, height)
    logo_size = max(72, int(round(min_dim * 0.34)))
    logo = trimmed.resize((logo_size, logo_size), Image.Resampling.LANCZOS)
    x = (width - logo_size) // 2
    y = (height - logo_size) // 2
    canvas.alpha_composite(logo, (x, y))
    return canvas.convert("RGB")


updated_icons = 0
for folder, (legacy_px, fg_px) in MIPMAP_SIZES.items():
    out_dir = RES_DIR / folder
    out_dir.mkdir(parents=True, exist_ok=True)
    make_square_icon(legacy_px, padding_ratio=0.05).save(out_dir / "ic_launcher.png", "PNG", optimize=True)
    make_round_icon(legacy_px).save(out_dir / "ic_launcher_round.png", "PNG", optimize=True)
    make_adaptive_foreground(fg_px).save(out_dir / "ic_launcher_foreground.png", "PNG", optimize=True)
    updated_icons += 3

# Keep Capacitor resources/icon.png synced too
res_icon = WEB_ROOT / "resources" / "icon.png"
res_icon.parent.mkdir(parents=True, exist_ok=True)
make_square_icon(1024, padding_ratio=0.06, bg_color=(255, 255, 255, 255)).save(res_icon, "PNG", optimize=True)

# Replace every Android splash.png while preserving its exact target dimensions
updated_splashes = 0
for splash_path in RES_DIR.glob("drawable*/splash.png"):
    with Image.open(splash_path) as existing:
        w, h = existing.size
    make_splash(w, h).save(splash_path, "PNG", optimize=True)
    updated_splashes += 1

print(f"[OK] Generated {updated_icons} Android launcher icons and {updated_splashes} branded splash screens from {SOURCE_ICON.name}")
