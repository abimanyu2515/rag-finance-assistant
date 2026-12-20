// Decorative stack of hatched blocks. Letters pick the color, dots are empty cells.
const ROWS = ['...g', '..og', '.ggg', 'lolg']
const COLOR: Record<string, string> = { g: 'bg-brand', o: 'bg-peach', l: 'bg-brand/40' }

const BlockArt = ({ className = '' }: { className?: string }) => (
  <div className={`grid grid-cols-4 gap-0.5 ${className}`} aria-hidden='true'>
    {ROWS.flatMap((row, y) => [...row].map((c, x) => (
      <span key={`${x}-${y}`} className={`aspect-square rounded-[22%] ${c === '.' ? '' : `hatch ${COLOR[c]}`}`} />
    )))}
  </div>
)

export default BlockArt
