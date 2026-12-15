const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The type's color dot (ADO's type color); without a known color, a neutral dot. The color is checked again before styling. */
export function TypeDot({ color }: { color?: string }) {
  return <span className="ps-type-dot" aria-hidden="true" style={color && HEX_COLOR.test(color) ? { background: color } : undefined} />;
}
