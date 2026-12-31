import { Request, Response } from "express";
import { Router } from "express";
import {
  addAsync,
  updateAsync,
  getAllAsync,
  getByTypeAsync,
  getOneOfByTypeAsync,
  deleteAsync,
  CONDITION_TYPES,
} from "./handlers/ConditionHandlers";

export default function conditionsRouter(router: Router): Router {
  router.get("/:automationId/conditions", async (req: Request, res: Response) => {
    const response = await getAllAsync(req, res);

    res.status(response.statusCode).json(response);
    return;
  });

  // A `:type` parameter would also match an encoded type, such as `week%64ay`, which validateRequest does not.
  for (const type of CONDITION_TYPES) {
    const conditionsPath = `/:automationId/conditions/${type}`;
    const conditionPath = `${conditionsPath}/:conditionId`;

    router.get(conditionsPath, async (req: Request, res: Response) => {
      const response = await getByTypeAsync(req, res, type);

      res.status(response.statusCode).json(response);
      return;
    });

    router.get(conditionPath, async (req: Request, res: Response) => {
      const response = await getOneOfByTypeAsync(req, res, type);

      res.status(response.statusCode).json(response);
      return;
    });

    router.post(conditionsPath, async (req: Request, res: Response) => {
      const response = await addAsync(req, res, type);

      res.status(response.statusCode).json(response);
      return;
    });

    router.patch(conditionPath, async (req: Request, res: Response) => {
      const response = await updateAsync(req, res, type);

      res.status(response.statusCode).json(response);
      return;
    });

    router.delete(conditionPath, async (req: Request, res: Response) => {
      const response = await deleteAsync(req, res, type);

      res.status(response.statusCode).json(response);
      return;
    });
  }

  return router;
}
