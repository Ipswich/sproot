import { Subcontroller as SubcontrollerResponse } from "@sproot/common/api/v2/Schemas";
import { Subcontroller } from "../../../subcontrollers/Subcontroller";

/** Never add a key or hotspot password here: viewers can read this response. */
export function toSubcontrollerResponse(subcontroller: Subcontroller): SubcontrollerResponse {
  return {
    id: subcontroller.id,
    name: subcontroller.name,
    hostName: subcontroller.hostName,
    type: subcontroller.type,
  };
}
