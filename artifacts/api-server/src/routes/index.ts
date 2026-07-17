import { Router, type IRouter } from "express";
import healthRouter from "./health";
import vectorizeRouter from "./vectorize";
import tokensRouter from "./tokens";
import checkoutRouter from "./checkout";

const router: IRouter = Router();

router.use(healthRouter);
router.use(vectorizeRouter);
router.use(tokensRouter);
router.use(checkoutRouter);

export default router;
