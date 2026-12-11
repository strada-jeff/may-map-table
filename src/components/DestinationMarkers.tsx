import { useDestinationPins } from "../hooks/useDestinationPins";
import { usePinVisible } from "../hooks/usePinVisible";
import { useRoute } from "../hooks/RouteContext";
import ModelHomeMarker from "./ModelHomeMarker";
import LocationMarker from "./LocationMarker";

export default function DestinationMarkers() {
  const { pins } = useDestinationPins();
  const pinVisible = usePinVisible();
  const { displayedRoute, exiting } = useRoute();
  // While directions are on, every pin but the destination hides under the
  // dim overlay; they fade back as the route fades out.
  const routeShowing = displayedRoute !== null && !exiting;

  return (
    <>
      {pins.map((pin) => {
        const visible = !routeShowing && pinVisible(pin);
        const active = displayedRoute?.destinationId === pin.id;
        return pin.kind === "model-home" ? (
          <ModelHomeMarker
            key={pin.id}
            pin={pin}
            visible={visible}
            active={active}
            fadeOut={active && exiting}
          />
        ) : (
          <LocationMarker
            key={pin.id}
            pin={pin}
            visible={visible}
            active={active}
            fadeOut={active && exiting}
          />
        );
      })}
    </>
  );
}
