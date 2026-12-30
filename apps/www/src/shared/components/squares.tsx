interface SquaresProps {
  /** One background class per square. */
  colors: readonly string[];
}

export function Squares({ colors }: SquaresProps) {
  return colors.map((color, index) => (
    // The squares never move, so the position is their identity.
    // oxlint-disable-next-line react/no-array-index-key
    <span key={index} className={`aspect-square ${color}`} />
  ));
}
