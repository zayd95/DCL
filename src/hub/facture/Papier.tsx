import { propre, type Page } from './dessin';

/** La page telle qu'elle sera imprimée. */
export function Papier({ page, className }: { page: Page; className?: string }) {
  return (
    <svg viewBox={`0 0 ${page.w} ${page.h}`} xmlns="http://www.w3.org/2000/svg" className={className} style={{ background: '#fff', display: 'block' }} fontFamily="Helvetica, Arial, 'Liberation Sans', sans-serif" role="img" aria-label="Page de facture">
      {page.traces.map((o, i) => o.t === 'texte'
        ? <text key={i} x={o.x} y={o.y} fontSize={o.size} fontWeight={o.bold ? 700 : 400} fill={o.color} textAnchor={o.align === 'right' ? 'end' : o.align === 'center' ? 'middle' : 'start'} xmlSpace="preserve">{propre(o.s)}</text>
        : o.t === 'trait' ? <line key={i} x1={o.x1} y1={o.y1} x2={o.x2} y2={o.y2} stroke={o.color} strokeWidth={o.w} strokeDasharray={o.dash} />
          : o.t === 'image' ? <image key={i} href={o.src} x={o.x} y={o.y} width={o.w} height={o.h} />
            : <rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} rx={o.r} fill={o.fill ?? 'none'} stroke={o.stroke} strokeWidth={o.stroke ? o.sw ?? 0.7 : undefined} />)}
    </svg>
  );
}
