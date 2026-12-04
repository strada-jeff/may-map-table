// The physical table's bezel covers this much of every screen edge (same on
// all four sides, so it holds when the app flips 180°). Controls and panel
// content keep clear of it; backgrounds still run to the edge. Also exposed
// to CSS as --bezel (main.tsx).
const BEZEL_PX = 80;

export const CONFIG = {
  layout: {
    bezelPx: BEZEL_PX,
    // Screen px the right-hand control column (rotate/zoom/help) takes from
    // the right edge: the bezel, its 65px margin and the 62px slider. Map
    // fits frame left of it.
    controlsRightPx: BEZEL_PX + 65 + 62,
  },
  welcomeScreen: {
    idleTimeoutMs: 200_000, // how long the app can sit idle before the welcome overlay reappears
  },
  map: {
    width: 3840, // pixel dimension of base artwork
    height: 2160,
    minZoom: Math.log2(1.15), // furthest the map controls can zoom out: the artwork 10% larger than the 4K viewport, so there's always room to pan (0 would fill it exactly, leaving none)
    maxZoom: 3, // furthest the map controls can zoom in; build:tiles matches this
    initialCenter: "main" as string | readonly [number, number], // network.svg #origins anchor id or [x, y] point
    initialZoom: 1.4, // zoom once the welcome screen is dismissed; Figma's 4K comps draw the map at ~1.43 (scale ~2.69)
    idleZoomOffset: 1, // idle view is initialZoom minus this, zoomed further out
    pinDetailZoomLevel: 2, // zoom the map flies to when a pin's details open
    pinFullSizeZoom: 1, // flags/balloons are full size at this zoom and closer; zoomed out past it they shrink, linearly...
    pinMinSizeZoom: 0.4, // ...until this zoom (the idle/start view), and stay that small further out...
    pinMinScale: 0.6, // ...at this fraction of full size. See KeepScale
    resharpenZoomRatio: 1.25, // while zooming in, the moving map is repainted sharp each time it grows by this factor (lower = sharper, more repaints mid-pinch). See useMapMovingLayers
  },
  // Tuned on the IR touch frame in ~/Sandbox/touch-poc (2026-09-24). All px
  // are screen px. See useMapGestures and usePinClick.
  touch: {
    panThresholdPx: 30, // finger travel before a one-finger drag pans the map, so tap jitter never moves it
    inertiaStrength: 0.1, // multiplier on release velocity for the glide after a flick; 0 disables
    pinch: {
      deadZonePx: 30, // fingers' spread must change this much before zoom starts
      smoothingMs: 20, // half-life: time for the map to close half the gap to the fingers. 0 = raw IR positions, higher = steadier but laggier
    },
    drawerSwipe: {
      thresholdPx: 30, // horizontal travel before a drag on the drawer starts moving it (vertical travel scrolls its list instead)
      flickVelocity: 0.5, // px/ms at release above which the drawer goes the flick's way, wherever it was let go
    },
    pinTap: {
      maxMovePx: 20, // finger travel beyond which a contact on a pin isn't a tap
      minContactMs: 50, // shorter contacts are IR ghost points
      mapDriftSlackPx: 20, // tap rejected only if the map moved more than the finger did, plus this (i.e. a pinch moved it)
      maxScaleChange: 0.06, // tap rejected if zoom changed more than this ratio during it
      artTolerancePx: 12, // a tap this close (screen px) to a pin's painted art or drawn tap area still opens it
    },
  },
  // Background artwork pyramid (tools/build-artwork.ts, ArtworkTiles): one
  // level per whole zoom step, 0..map.maxZoom, level z being the artwork at
  // map.width * 2^z px. Every level is cut into tiles of this size, in that
  // level's own pixels, so must divide map.width x map.height evenly.
  tiles: {
    width: 960,
    height: 540,
  },
  routing: {
    maxSnapDistance: 60, // map units; a pin farther than this from a road is reported as misplaced (it still routes, from the nearest road)
    fitPaddingPx: 200, // Screen-pixel padding when the map fits to a route or filter, measured from the UI around the map (closed drawer strip or open panel on the left, control column on the right), not the screen edge.
    maxFitZoom: 2, // closest a route fit zooms (4x, vs map.maxZoom's 8x): a very short route (Ollie's, whose pin sits on its origin) otherwise fills the screen with a giant "you are here" badge that covers the directions label
    destinationBufferPx: 200, // extra screen px kept around the destination's flag/balloon in a route fit, so the place's art around it shows too
    // Where each origin's "you are here" badge is drawn — independent of
    // that #origins anchor itself, which network.svg pins onto the road
    // network for snapping/routing and shouldn't be nudged just to make the
    // badge look right. Keyed by origin id (which network the active route
    // came from — see RouteContext/RouteLine); an origin absent here just
    // uses its own anchor point. Override with a point only if the badge
    // needs to sit somewhere visually different (e.g. centered on the
    // "home" artwork) than where that origin's routes actually start.
    youAreHereBadgePoints: {} as Record<
      string,
      string | readonly [number, number]
    >,
  },
  drawer: {
    panelWidthPx: 826 + BEZEL_PX, // the sidebar, widened by the bezel so its content keeps its width; the filter fit keeps flags right of it while it's open
    peekPx: 35 + BEZEL_PX, // how much of it still shows at the screen edge while closed, 35px past the bezel so the strip and tab clear it
  },
  details: {
    panelWidthPx: 1728 + BEZEL_PX, // Figma Info_card_overlay's 2160 narrowed 20%, plus the bezel; kiosk screen is fixed, so this is a constant, not measured
  },
} as const;
