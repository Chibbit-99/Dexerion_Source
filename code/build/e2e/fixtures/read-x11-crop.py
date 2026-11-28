"""Read a small, explicitly bounded rectangle from the runner's X11 desktop.

Only composite display pixels for the requested synthetic test crop are read.
No image file is created.
"""
import ctypes as C
import json
import sys

W = H = 6


class XImage(C.Structure):
    """The public XImage fields through the TrueColor channel masks."""

    _fields_ = [
        ("width", C.c_int), ("height", C.c_int), ("xoffset", C.c_int),
        ("format", C.c_int), ("data", C.c_void_p), ("byte_order", C.c_int),
        ("bitmap_unit", C.c_int), ("bitmap_bit_order", C.c_int),
        ("bitmap_pad", C.c_int), ("depth", C.c_int),
        ("bytes_per_line", C.c_int), ("bits_per_pixel", C.c_int),
        ("red_mask", C.c_ulong), ("green_mask", C.c_ulong), ("blue_mask", C.c_ulong),
    ]


def bind(lib, name, result, args):
    fn = getattr(lib, name)
    fn.restype, fn.argtypes = result, args
    return fn


def color(pixel, mask):
    if mask == 0:
        raise RuntimeError("X11 image has no TrueColor channel mask")
    shift = (mask & -mask).bit_length() - 1
    return round(((pixel & mask) >> shift) * 255 / (mask >> shift))


def read(x, y):
    lib = C.CDLL("libX11.so.6")
    display_in = [C.c_void_p]
    display = bind(lib, "XOpenDisplay", C.c_void_p, [C.c_char_p])(None)
    if not display:
        raise RuntimeError("X11 display is not available")
    try:
        scr = bind(lib, "XDefaultScreen", C.c_int, display_in)(display)
        width = bind(lib, "XDisplayWidth", C.c_int, display_in + [C.c_int])(display, scr)
        height = bind(lib, "XDisplayHeight", C.c_int, display_in + [C.c_int])(display, scr)
        if not (0 <= x <= width - W and 0 <= y <= height - H):
            raise RuntimeError("synthetic crop does not fit the X11 screen")
        root = bind(lib, "XDefaultRootWindow", C.c_ulong, display_in)(display)
        image_ptr = C.POINTER(XImage)
        image = bind(lib, "XGetImage", image_ptr, [
            C.c_void_p, C.c_ulong, C.c_int, C.c_int, C.c_uint, C.c_uint,
            C.c_ulong, C.c_int,
        ])(display, root, x, y, W, H, C.c_ulong(-1).value, 2)  # ZPixmap
        if not image:
            raise RuntimeError("X11 did not produce a crop")
        try:
            masks = [image.contents.red_mask, image.contents.green_mask, image.contents.blue_mask]
            get_pixel = bind(lib, "XGetPixel", C.c_ulong, [image_ptr, C.c_int, C.c_int])
            pixels = (get_pixel(image, u, v) for v in range(H) for u in range(W))
            return [[color(pixel, mask) for mask in masks] for pixel in pixels]
        finally:
            bind(lib, "XDestroyImage", C.c_int, [image_ptr])(image)
    finally:
        bind(lib, "XCloseDisplay", C.c_int, display_in)(display)


if __name__ == "__main__":
    try:
        print(json.dumps(read(int(sys.argv[1]), int(sys.argv[2]))))
    except (OSError, RuntimeError, ValueError, IndexError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
