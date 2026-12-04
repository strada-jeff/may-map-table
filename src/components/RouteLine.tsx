import { useLayoutEffect, useMemo, useState } from "react";
import { useMapControls } from "../hooks/MapControlsContext";
import { useDetails } from "../hooks/DetailsContext";
import { useDestinationPins } from "../hooks/useDestinationPins";
import { markerAnchor, markerBox } from "./markerBoxes";
import { chooseLabelSide, type LabelSide } from "./directionsLabel";
import { artworkPiece } from "../data/artwork";
import { useRoute } from "../hooks/RouteContext";
import { useDebugMode } from "../hooks/useDebugMode";
import gsap from "gsap";
import { CONFIG } from "../config";
import { distance, resolveMapPoint } from "../routing";
import {
  fitTransform,
  uiFitInsets,
  tweenTransform,
  zoomToScale,
} from "../hooks/mapTransform";
import type { ActiveRoute } from "../types/routing";
import { ROUTE_EXIT_FADE_MS } from "./routePanes";
import YouAreHerePinArtwork, {
  CIRCLE_CX as BADGE_CIRCLE_CX,
  CIRCLE_CY as BADGE_CIRCLE_CY,
  CIRCLE_RADIUS as BADGE_CIRCLE_RADIUS,
} from "./YouAreHerePinIcon";
import LetsEatBadgeArtwork, {
  CIRCLE_CX as LETS_EAT_CIRCLE_CX,
  CIRCLE_CY as LETS_EAT_CIRCLE_CY,
  WIDTH as LETS_EAT_WIDTH,
  HEIGHT as LETS_EAT_HEIGHT,
} from "./LetsEatBadgeArtwork";

type RouteLineProps = {
  route: ActiveRoute;
  /** True while RouteContext is fading this out ahead of a route change. */
  fadeOut: boolean;
};

// Static ids are fine — RouteEffects only ever renders one RouteLine at a
// time (a new route replaces the old one rather than adding a second).
const MASK_ID = "route-line-reveal-mask";
const BADGE_CUTOUT_MASK_ID = "route-line-badge-cutout-mask";
const SKETCH_FILTER_ID = "route-line-sketch-filter";
const ARROW_SKETCH_FILTER_ID = "route-arrow-sketch-filter";
const BADGE_SKETCH_FILTER_ID = "route-line-badge-sketch-filter";
const DRAW_DURATION_S = 3;
const ARROW_POP_DURATION_S = 0.35;
// 25% shorter than the original "36 22".

const DASH_LENGTH = 8;
const DASH_GAP = 6;
const DASH_ARRAY = `${DASH_LENGTH} ${DASH_GAP}`;
// Figma's own filter on the comp's path (fractal-noise feTurbulence run
// through feDisplacementMap), tuned for the line's actual stroke width.
const SKETCH_BASE_FREQUENCY = 0.6;
const SKETCH_DISPLACEMENT_SCALE = 4;
// Screen px (non-scaling-stroke), so doubled from the 1080p-tuned 3.5/3/3.5
// for the 4K (1x DPR) canvas — same on-screen weight as before. Kept
// proportional so the mask's reveal corridor still covers the widest
// visible stroke plus its rounded caps.
const SHADOW_STROKE_WIDTH = 3.5;
const LINE_STROKE_WIDTH = 3;
const MASK_STROKE_WIDTH = 3.5;
// Local-space triangle, tip at (+size, 0) — rotated to the final segment's
// angle at render time, so 0deg here means "pointing along +x".
const ARROW_SIZE = 4;

// The "you are here" badge's on-screen circle radius. Drawing it here
// (rather than as a separate marker) means its ring can reuse the line's
// own DASH_LENGTH/DASH_GAP/SHADOW_STROKE_WIDTH/LINE_STROKE_WIDTH/sketch-
// filter constants directly — one real definition instead of two files
// trying to independently arrive at the same numbers.
const BADGE_RADIUS_PX = 24;
const BADGE_SCALE = BADGE_RADIUS_PX / BADGE_CIRCLE_RADIUS;
// The badge artwork's bounds around its circle's center, in map units:
// [left, top, right, bottom]. The artwork spans x 0–246, y 4–213 in its own
// space (the arc of text rises above the circle); the ring's strokes add a
// little below.
const BADGE_EXTENT = [
  -BADGE_CIRCLE_CX * BADGE_SCALE,
  (4 - BADGE_CIRCLE_CY) * BADGE_SCALE,
  (246 - BADGE_CIRCLE_CX) * BADGE_SCALE,
  BADGE_RADIUS_PX + SHADOW_STROKE_WIDTH,
] as const;
// The same for the "Let's eat!" badge, drawn at the same scale: its own
// artwork, ring and all, with the extra line of text below the ring.
const LETS_EAT_BADGE_EXTENT = [
  -LETS_EAT_CIRCLE_CX * BADGE_SCALE,
  -LETS_EAT_CIRCLE_CY * BADGE_SCALE,
  (LETS_EAT_WIDTH - LETS_EAT_CIRCLE_CX) * BADGE_SCALE,
  (LETS_EAT_HEIGHT - LETS_EAT_CIRCLE_CY) * BADGE_SCALE,
] as const;
const BADGE_RING_STROKE_WIDTH = LINE_STROKE_WIDTH / BADGE_SCALE;
const BADGE_RING_SHADOW_STROKE_WIDTH = SHADOW_STROKE_WIDTH / BADGE_SCALE;
const BADGE_RING_DASH_ARRAY = `${DASH_LENGTH / BADGE_SCALE} ${DASH_GAP / BADGE_SCALE}`;
const BADGE_SKETCH_BASE_FREQUENCY = SKETCH_BASE_FREQUENCY * BADGE_SCALE;
const BADGE_SKETCH_DISPLACEMENT_SCALE = SKETCH_DISPLACEMENT_SCALE / BADGE_SCALE;

// Generous margin beyond the artwork's own bounds so the mask's covering
// rect can never clip a stroke sitting right at the edge.
const MASK_MARGIN = 512;
const MASK_X = -MASK_MARGIN;
const MASK_Y = -MASK_MARGIN;
const MASK_WIDTH = CONFIG.map.width + 2 * MASK_MARGIN;
const MASK_HEIGHT = CONFIG.map.height + 2 * MASK_MARGIN;

/**
 * Drawn as plain children of the shared master <svg> (see MapView), in the
 * same artwork-pixel coordinate space as the artwork and destination
 * anchors — panning/zooming the whole scene repositions this for free via
 * the shared transform, no per-frame recompute needed at all (contrast the
 * old Leaflet version, which had to re-project onto layer points on every
 * 'zoom'/'viewreset'/'resize').
 *
 * `vectorEffect="non-scaling-stroke"` still matters here even without
 * Leaflet: it keeps the stroke a constant screen width as the shared
 * transform's CSS scale changes, rather than the stroke growing/shrinking
 * along with the artwork the way an ordinary SVG stroke would.
 *
 * Also draws the "you are here" badge, in the same coordinate space — see
 * BADGE_* above.
 *
 * The dashed look and the "draw in" animation are two separate layers on
 * purpose: an SVG <mask> containing a solid stroke whose strokeDashoffset
 * is tweened from the path's full length down to 0 reveals a *growing*
 * solid line, and the actual dashed/dotted strokes are drawn underneath
 * that mask — so the dash pattern doesn't shift or "march" as it animates,
 * it just gets progressively uncovered.
 */
export default function RouteLine({ route, fadeOut }: RouteLineProps) {
  const controls = useMapControls();
  // A trail can have several lines; directions always have one.
  const lines = useMemo<[number, number][][]>(
    () =>
      route.lines
        .map((line) => line.map(([x, y]): [number, number] => [x, y]))
        .filter((line) => line.length >= 2),
    [route.lines],
  );
  const points = useMemo(() => lines.flat(), [lines]);
  const hasArrow = route.kind === "directions";
  const badgePoint = useMemo<[number, number]>(
    () =>
      resolveMapPoint(
        CONFIG.routing.youAreHereBadgePoints[route.originId] ?? route.originId,
      ) as [number, number],
    [route.originId],
  );
  const [drawT, setDrawT] = useState(0);
  const [arrowT, setArrowT] = useState(0);
  const [badgeVisible, setBadgeVisible] = useState(false);

  // DetailsContext keeps the details panel open for a route to its own pin
  // ("show on map"), so the fit goes into the map space right of it.
  const { activePinId } = useDetails();
  const detailsOpenForRoute = activePinId === route.destinationId;

  // The route ends at the destination's foot on the road; the flag or
  // balloon rises above it, so it's fitted whole too, with room around it
  // for the place's art — and its directions label, on whichever side of
  // it covers the least of this route and the place's art.
  const { pins } = useDestinationPins();
  const destination = pins.find((p) => p.id === route.destinationId);
  // The CMS's "Let's eat!" badge box swaps in that badge for this route.
  const letsEat = destination?.letsEatBadge === true;
  const badgeExtent = letsEat ? LETS_EAT_BADGE_EXTENT : BADGE_EXTENT;
  const { setLabelSide, labelSize } = useRoute();
  const debug = useDebugMode();

  // Fits the route's bounds into view, then starts the draw-in animation
  // once that settle finishes — mirrors the old flyToBounds-then-moveend
  // sequencing, just driven by our own GSAP tween instead of Leaflet's.
  useLayoutEffect(() => {
    setDrawT(0);
    setArrowT(0);
    setBadgeVisible(false);

    const wrapper = controls.wrapper;
    if (!wrapper) return;
    const { width, height } = wrapper.getBoundingClientRect();
    const padding = CONFIG.routing.fitPaddingPx;
    // The "you are here" badge is drawn in map units around badgePoint, so
    // its whole artwork (ring plus the "YOU ARE HERE" arc above) is fitted
    // as two corner points, not just the route's start.
    const [bx, by] = badgePoint;
    const badgeCorners: [number, number][] = [
      [bx + badgeExtent[0], by + badgeExtent[1]],
      [bx + badgeExtent[2], by + badgeExtent[3]],
    ];
    const fitWith = (side: LabelSide) =>
      fitTransform(
        { width, height },
        [...points, ...badgeCorners],
        padding,
        zoomToScale(CONFIG.map.minZoom),
        zoomToScale(Math.min(CONFIG.routing.maxFitZoom, CONFIG.map.maxZoom)),
        uiFitInsets(detailsOpenForRoute ? CONFIG.details.panelWidthPx : 0),
        destination
          ? [markerBox(destination, CONFIG.routing.destinationBufferPx, { side, size: labelSize.current })]
          : [],
      );
    // The label keeps a fixed screen size while the map zooms, so what it
    // covers depends on the framing's scale: frame with it below (Figma's
    // place for it), choose its side at that scale, and reframe only if it
    // moves.
    let target = fitWith("below");
    let side: LabelSide = "below";
    if (destination) {
      const choice = chooseLabelSide({
        position: destination.position,
        anchor: markerAnchor(destination),
        lines,
        piece: artworkPiece(destination.artwork),
        badge: [badgeCorners[0][0], badgeCorners[0][1], badgeCorners[1][0], badgeCorners[1][1]],
        scale: target.scale,
        size: labelSize.current,
      });
      side = choice.side;
      if (debug.enabled) console.info(`Directions label for "${destination.id}": ${side}`, choice.costs);
      if (side !== "below") target = fitWith(side);
    }
    setLabelSide(side);
    const fitTween = tweenTransform(controls, target);

    let timeline: gsap.core.Timeline | null = null;
    function startDraw() {
      setBadgeVisible(true);
      const drawProxy = { t: 0 };
      const arrowProxy = { t: 0 };
      timeline = gsap.timeline();
      timeline.to(drawProxy, {
        t: 1,
        duration: DRAW_DURATION_S,
        ease: "power2.inOut",
        onUpdate: () => setDrawT(drawProxy.t),
      });
      // A trail has no one direction of travel: no arrowhead.
      if (hasArrow)
        timeline.to(
          arrowProxy,
          {
            t: 1,
            duration: ARROW_POP_DURATION_S,
            ease: "back.out(2.5)",
            onUpdate: () => setArrowT(arrowProxy.t),
          },
          "-=0.05",
        );
    }
    fitTween.eventCallback("onComplete", startDraw);

    return () => {
      fitTween.kill();
      timeline?.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, points]);

  // Every line draws in together over the same time, each revealing its
  // own length.
  const drawn = lines.map((line) => {
    let length = 0;
    for (let i = 1; i < line.length; i++) length += distance(line[i - 1]!, line[i]!);
    return { attr: line.map(([x, y]) => `${x},${y}`).join(" "), length };
  });

  // A pin that sits on its origin (Welcome Cafe) has no line to draw, and
  // its own art covers the origin: no badge either, as the visitor is
  // already there. The resting badge stays hidden for the route. A pin with
  // the "Let's eat!" badge (Ollie's Market, on the same spot) still shows
  // it: the CMS asked for it.
  if (lines.length === 0 && !letsEat) return null;
  const last = lines[lines.length - 1];
  let arrow: { x: number; y: number; angle: number } | null = null;
  if (hasArrow && last) {
    const [endX, endY] = last[last.length - 1]!;
    const [prevX, prevY] = last[last.length - 2]!;
    arrow = { x: endX, y: endY, angle: (Math.atan2(endY - prevY, endX - prevX) * 180) / Math.PI };
  }

  return (
    <g
      style={{
        opacity: fadeOut ? 0 : 1,
        transition: `opacity ${ROUTE_EXIT_FADE_MS}ms ease`,
      }}
    >
      <defs>
        {/* Both masks below get an explicit userSpaceOnUse region spanning
            a generous area around the artwork — masks default to
            objectBoundingBox with a region computed from the *masked
            element's own geometry*, and a polyline whose points happen to
            be perfectly horizontal or vertical has a bounding box that's
            zero-width or zero-height in that axis. Fixed absolute
            coordinates sidestep that regardless of the path's own shape. */}
        <mask
          id={BADGE_CUTOUT_MASK_ID}
          maskUnits="userSpaceOnUse"
          x={MASK_X}
          y={MASK_Y}
          width={MASK_WIDTH}
          height={MASK_HEIGHT}
        >
          <rect
            x={MASK_X}
            y={MASK_Y}
            width={MASK_WIDTH}
            height={MASK_HEIGHT}
            fill="#fff"
          />
          {badgePoint && (
            <circle
              cx={badgePoint[0]}
              cy={badgePoint[1]}
              r={BADGE_RADIUS_PX}
              fill="#000"
            />
          )}
        </mask>
        <mask
          id={MASK_ID}
          maskUnits="userSpaceOnUse"
          x={MASK_X}
          y={MASK_Y}
          width={MASK_WIDTH}
          height={MASK_HEIGHT}
        >
          {drawn.map(({ attr, length }, i) => (
            <polyline
              key={i}
              points={attr}
              fill="none"
              stroke="#fff"
              strokeWidth={MASK_STROKE_WIDTH}
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={`${length} ${length}`}
              strokeDashoffset={length * (1 - drawT)}
            />
          ))}
        </mask>
        <filter
          id={SKETCH_FILTER_ID}
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency={`${SKETCH_BASE_FREQUENCY} ${SKETCH_BASE_FREQUENCY}`}
            numOctaves={3}
            seed={1988}
            result="sketchNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="sketchNoise"
            scale={SKETCH_DISPLACEMENT_SCALE}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        {/* Same idea as the line's filter, tuned separately for the
            arrowhead's much smaller size. */}
        <filter
          id={ARROW_SKETCH_FILTER_ID}
          x="-60%"
          y="-60%"
          width="220%"
          height="220%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.15 0.15"
            numOctaves={3}
            seed={1988}
            result="arrowSketchNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="arrowSketchNoise"
            scale={8}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        {/* Same filter technique again, pre-compensated by BADGE_SCALE (see
            above) since this one gets shrunk along with the rest of the
            badge. */}
        <filter
          id={BADGE_SKETCH_FILTER_ID}
          x="-40%"
          y="-40%"
          width="180%"
          height="180%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency={`${BADGE_SKETCH_BASE_FREQUENCY} ${BADGE_SKETCH_BASE_FREQUENCY}`}
            numOctaves={3}
            seed={1988}
            result="badgeSketchNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="badgeSketchNoise"
            scale={BADGE_SKETCH_DISPLACEMENT_SCALE}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
      <g mask={`url(#${BADGE_CUTOUT_MASK_ID})`}>
        <g mask={`url(#${MASK_ID})`} filter={`url(#${SKETCH_FILTER_ID})`}>
          {drawn.map(({ attr }, i) => (
            <g key={i}>
              <polyline
                points={attr}
                fill="none"
                stroke="#152f3c"
                strokeOpacity={0.35}
                strokeWidth={SHADOW_STROKE_WIDTH}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={DASH_ARRAY}
              />
              <polyline
                points={attr}
                fill="none"
                stroke="#ffffff"
                strokeWidth={LINE_STROKE_WIDTH}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={DASH_ARRAY}
              />
            </g>
          ))}
        </g>
        {arrow && (
          <g
            transform={`translate(${arrow.x}, ${arrow.y}) rotate(${arrow.angle}) scale(${0.5 + 0.5 * arrowT})`}
            opacity={arrowT}
            filter={`url(#${ARROW_SKETCH_FILTER_ID})`}
          >
            <path
              d={`M${-ARROW_SIZE},${-ARROW_SIZE} L${ARROW_SIZE * 0.9},0 L${-ARROW_SIZE},${ARROW_SIZE} Z`}
              fill="#ffffff"
            />
          </g>
        )}
      </g>
      {badgePoint && (
        <g
          transform={`translate(${badgePoint[0]}, ${badgePoint[1]}) scale(${BADGE_SCALE}) translate(${letsEat ? -LETS_EAT_CIRCLE_CX : -BADGE_CIRCLE_CX}, ${letsEat ? -LETS_EAT_CIRCLE_CY : -BADGE_CIRCLE_CY})`}
          style={{
            opacity: badgeVisible ? 1 : 0,
            transition: "opacity 400ms ease",
          }}
        >
          {letsEat ? (
            <LetsEatBadgeArtwork />
          ) : (
            <>
              <YouAreHerePinArtwork />
              <circle
                cx={BADGE_CIRCLE_CX}
                cy={BADGE_CIRCLE_CY}
                r={BADGE_CIRCLE_RADIUS}
                fill="none"
                stroke="#152f3c"
                strokeOpacity={0.35}
                strokeWidth={BADGE_RING_SHADOW_STROKE_WIDTH}
                strokeLinecap="round"
                strokeDasharray={BADGE_RING_DASH_ARRAY}
                filter={`url(#${BADGE_SKETCH_FILTER_ID})`}
              />
              <circle
                cx={BADGE_CIRCLE_CX}
                cy={BADGE_CIRCLE_CY}
                r={BADGE_CIRCLE_RADIUS}
                fill="none"
                stroke="#fff"
                strokeWidth={BADGE_RING_STROKE_WIDTH}
                strokeLinecap="round"
                strokeDasharray={BADGE_RING_DASH_ARRAY}
                filter={`url(#${BADGE_SKETCH_FILTER_ID})`}
              />
            </>
          )}
        </g>
      )}
    </g>
  );
}
