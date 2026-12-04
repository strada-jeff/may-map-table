import { artworkPiece } from "../data/artwork";
import { useTappablePins } from "../hooks/useMapTargetTap";

/**
 * `?debug=touch` overlay of what a tap on the map itself can open
 * (useMapTargetTap): each tappable pin's art box, dashed (only its painted
 * pixels count), and its tap areas drawn in the CMS, filled. Drawn in the
 * scene's SVG, so in map units.
 */
export default function DebugTapTargets() {
  const pins = useTappablePins();
  return (
    <g className="debug-tap-targets">
      {pins.map((pin) => {
        const piece = artworkPiece(pin.artwork);
        return (
          <g key={pin.id}>
            {piece && (
              <rect
                x={piece.box[0]}
                y={piece.box[1]}
                width={piece.box[2]}
                height={piece.box[3]}
                fill="none"
                stroke="#e0218a"
                strokeWidth={2}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {pin.tapArea?.map((ring, i) => (
              <polygon
                key={i}
                points={ring.map((p) => p.join(",")).join(" ")}
                fill="rgba(224, 122, 31, 0.25)"
                stroke="#e07a1f"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}
