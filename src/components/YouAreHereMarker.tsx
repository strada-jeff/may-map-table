import { useMemo } from "react";
import { CONFIG } from "../config";
import { resolveMapPoint } from "../routing";
import { origins } from "../routing/generated";
import { useRoute } from "../hooks/RouteContext";
import { useWelcome } from "../hooks/WelcomeContext";
import KeepScale from "./KeepScale";
import circleArt from "../assets/you-are-here/circle.png";
import mArt from "../assets/you-are-here/m.png";
import ringArt from "../assets/you-are-here/ring.svg";

// Figma "youarehere" (2605:12249): a 209px disc, the M, and the
// "YOU ARE HERE" ring, which turns once every 12s.
const SIZE = 209;

/**
 * The table's own spot on the map while nothing is routed: the same point
 * the route's badge marks (the first origin, or its youAreHereBadgePoints
 * override), so the two hand over in place. RouteLine draws the route's own
 * badge, so this one hides while a route or trail shows, fading back as it
 * fades out; it also hides behind the welcome screen. Pin-sized at every
 * zoom (KeepScale), and never tappable.
 */
export default function YouAreHereMarker() {
  const { displayedRoute, exiting } = useRoute();
  const { isIdle } = useWelcome();
  const originId = origins[0]?.id;
  const point = useMemo(
    () => (originId ? resolveMapPoint(CONFIG.routing.youAreHereBadgePoints[originId] ?? originId) : null),
    [originId],
  );
  if (!point) return null;

  const visible = !isIdle && !(displayedRoute !== null && !exiting);

  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: point[0], top: point[1], opacity: visible ? 1 : 0, transition: "opacity 260ms ease" }}
      aria-hidden
    >
      {/* transformOrigin "0 0": KeepScale pivots on the point itself, and the
          badge is centered on it below. */}
      <KeepScale style={{ transformOrigin: "0 0" }}>
        <div className="relative" style={{ width: SIZE, height: SIZE, transform: `translate(${-SIZE / 2}px, ${-SIZE / 2}px)` }}>
          <img alt="" src={circleArt} width={SIZE} height={SIZE} className="absolute inset-0 block max-w-none" />
          <img
            alt=""
            src={mArt}
            className="absolute block max-w-none"
            style={{ left: "33.09%", top: "35.13%", width: "34.18%", height: "28.79%" }}
          />
          <img
            alt=""
            src={ringArt}
            className="you-are-here-spin absolute block max-w-none"
            style={{ left: "10.24%", top: "10.25%", width: "80%", height: "80.01%" }}
          />
        </div>
      </KeepScale>
    </div>
  );
}
