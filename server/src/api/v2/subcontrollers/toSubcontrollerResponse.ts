import { Subcontroller } from "@sproot/common/api/v2/Schemas";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";

/** Never add a key or hotspot password here: viewers can read this response. */
export function toSubcontrollerResponse(subcontroller: SDBSubcontroller): Subcontroller {
  return {
    id: subcontroller.id,
    name: subcontroller.name,
    hostName: subcontroller.hostName,
    type: subcontroller.type,
  };
}
