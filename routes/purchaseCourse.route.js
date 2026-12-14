import express from "express";
import isAuthenticated from "../middlewares/isAuthenticated.js";
import {
  createCheckoutSession,
  verifyPayment,
  getAllPurchasedCourse,
  getCourseDetailWithPurchaseStatus,
} from "../controller/coursePurchase.controller.js";

const router = express.Router();

// Razorpay checkout flow
router.post("/checkout/create-checkout-session", isAuthenticated, createCheckoutSession);
router.post("/checkout/verify-payment", isAuthenticated, verifyPayment);
router.route("/verify").post(isAuthenticated, verifyPayment);
// Course purchase queries
router.get("/course/:courseId/detail-with-status", isAuthenticated, getCourseDetailWithPurchaseStatus);
router.get("/", isAuthenticated, getAllPurchasedCourse);

export default router;