import { Router, type IRouter } from "express";
import healthRouter from "./health";
import vectorizeRouter from "./vectorize";

const router: IRouter = Router();

router.use(healthRouter);
router.use(vectorizeRouter);

export default router;
