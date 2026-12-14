PLACES = 8

def places_css(total):
    item = f'.sidemenuItem[data-total="{total}"]'
    opened = f".panel-sidemenu--opened {item}"
    spacing = 26 / total
    css = (f"{item}{{--si-gap:.3rem;--si-size:5.6rem;--si-size_:4rem;--si-offset-x:.6rem;--si-opacity:1;--si-dir:1;"
           f"--si-scale:{(spacing - 0.3) / 5.6:.4f};"
           "--si-offset-y:calc((var(--si-size) * var(--si-scale) + var(--si-gap)) * var(--si-gap-count))}"
           f'{opened}[data-index="0"]{{--si-scale:1;--si-offset-x:1rem;--si-offset-y:0rem}}'
           f'{opened}[data-index^="-"]{{--si-dir:-1}}'
           f'{opened}[data-index*="1"]{{--si-scale:.89286;--si-offset-x:2rem;--si-offset-y:5.9rem}}'
           f'{opened}[data-index*="2"]{{--si-scale:.78571;--si-offset-x:4rem;--si-offset-y:10.8rem}}'
           f'{opened}[data-index*="3"]{{--si-scale:.64286;--si-offset-x:7rem;--si-offset-y:15rem}}'
           + ",".join(f'{opened}[data-index*="{i}"]' for i in range(3, 10)) + "{--si-opacity:0}"
           + ",".join(f'{opened}[data-index*="{i}"]' for i in range(4, 10))
           + "{--si-scale:.64286;--si-offset-x:11rem;--si-offset-y:18.8rem}")
    return css + "".join(f"{item}:nth-of-type({n + 1}){{--si-gap-count:{n - (total - 1) / 2:g}}}"
                         for n in range(total)) + "\n"
def seven_and_eight_places(text):
    return text + "".join(places_css(n) for n in range(7, PLACES + 1))
