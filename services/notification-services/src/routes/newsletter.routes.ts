import { Router } from "express";
import * as newsletterController from "../controllers/newsletter.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { requirePermission } from "../middlewares/rbac.middleware";
import { generalLimiter, publicFormLimiter } from "../middlewares/rateLimiter.middleware";

const router = Router();

router.post("/subscribe", publicFormLimiter, newsletterController.subscribeHandler);

router.get(
  "/subscribers",
  generalLimiter,
  requireAuth,
  requirePermission("NEWSLETTER_READ"),
  newsletterController.listSubscribersHandler
);

export default router;