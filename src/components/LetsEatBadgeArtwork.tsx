import ringArt from "../assets/you-are-here-lets-eat/ring.png";
import mArt from "../assets/you-are-here-lets-eat/m.png";
import youAreHereArt from "../assets/you-are-here-lets-eat/you-are-here.svg";
import letsEatArt from "../assets/you-are-here-lets-eat/lets-eat.svg";

// Figma "youarehere_ollies" (2708:14982): the route's "you are here" badge
// with "LET'S EAT!" along its bottom, for pins whose CMS "Let's eat!
// badge" box is ticked (BasePin.letsEatBadge). Laid out in the frame's own
// 244 x 261 space, which is the same scale as YouAreHerePinArtwork's:
// RouteLine centers CIRCLE_CX/CY on the badge point and scales it the same,
// so the two badges sit in the same place at the same size.
export const CIRCLE_CX = 122.137;
export const CIRCLE_CY = 128.576;
export const WIDTH = 244.072;
export const HEIGHT = 260.699;

export default function LetsEatBadgeArtwork() {
  return (
    <>
      {/* The dashed ring, its grain texture baked in: 160 x 160, drawn
          5 px larger all round for the grain that spills past it. */}
      <image href={ringArt} x={37.137} y={43.576} width={170} height={170} />
      <image href={mArt} x={74.637} y={88.576} width={95} height={80} />
      <image href={youAreHereArt} x={0} y={0} width={244.072} height={92.485} />
      <image href={letsEatArt} x={20.373} y={194.022} width={203.052} height={66.676} />
    </>
  );
}
