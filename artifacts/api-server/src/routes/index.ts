import { Router, type IRouter } from "express";
import healthRouter from "./health";
import vectorizeRouter from "./vectorize";
import tokensRouter from "./tokens";
import checkoutRouter from "./checkout";
import helpRouter from "./help";
import blogRouter from "./blog";
import purchasesRouter from "./purchases";
import billingRouter from "./billing";
import developerRouter from "./developer";
import mcpRouter from "./mcp";
import adminBlogRouter from "./adminBlog";

const router: IRouter = Router();

router.use(healthRouter);
router.use(vectorizeRouter);
router.use(tokensRouter);
router.use(checkoutRouter);
router.use("/help", helpRouter);
router.use(blogRouter);
router.use(purchasesRouter);
router.use(billingRouter);
router.use(developerRouter);
router.use(mcpRouter);
router.use(adminBlogRouter);

export default router;
