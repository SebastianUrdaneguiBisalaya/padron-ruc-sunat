/** The symbol of the project, in the colour of the text. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg aria-hidden className={className} viewBox="0 0 4 4" shapeRendering="crispEdges">
      <path fill="currentColor" d="M0 0h4v1H0zM0 1h1v3H0zM3 1h1v1H3zM1 2h2v1H1zM3 3h1v1H3z" />
    </svg>
  );
}
