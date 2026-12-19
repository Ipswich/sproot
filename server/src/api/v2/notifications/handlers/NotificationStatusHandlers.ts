import { Request, Response } from "express";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { INotificationDeliveryStatus } from "@sproot/common/notifications/INotificationDestination";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

export async function getAsync(
  req: Request,
  res: Response,
): Promise<SuccessResponse<INotificationDeliveryStatus>> {
  const appriseClient: AppriseClient | null = req.app.get(DI_KEYS.AppriseClient) ?? null;
  const data: INotificationDeliveryStatus =
    appriseClient == null
      ? { enabled: false, reachable: null }
      : { enabled: true, reachable: await appriseClient.isReachableAsync() };
  return { statusCode: 200, content: { data }, ...res.locals["defaultProperties"] };
}
