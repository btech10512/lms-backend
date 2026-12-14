import crypto from "crypto";
import Razorpay from "razorpay";
import { Course } from "../models/course.model.js";
import { CoursePurchase } from "../models/coursePurchase.model.js";
import { User } from "../models/user.model.js";
import mongoose from "mongoose";

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_API_KEY,
  key_secret: process.env.RAZORPAY_SECRET_KEY,
});

export const createCheckoutSession = async (req, res) => {
  try {
    const userId = req.id;
    const rawCourseId = req.body?.courseId;
    const courseId =
      typeof rawCourseId === "object" && rawCourseId !== null
        ? rawCourseId.courseId
        : rawCourseId;

    if (!courseId || !mongoose.isObjectIdOrHexString(courseId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Course ID is required",
      });
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }

    if (typeof course.coursePrice !== "number" || course.coursePrice <= 0) {
      return res.status(400).json({ success: false, message: "Invalid course price for paid checkout" });
    }

    // Prevent duplicate completed purchases for the same user and course
    const existingPurchase = await CoursePurchase.exists({
      userId,
      courseId,
      status: "completed",
    });

    if (existingPurchase) {
      return res.status(400).json({ success: false, message: "Course already purchased" });
    }

    const amountInPaise = Math.round(course.coursePrice * 100);

    const options = {
      amount: amountInPaise,
      currency: "INR",
      receipt: `rcpt_${Date.now()}`,
      notes: {
        courseId: course._id.toString(),
        userId: userId.toString(),
      },
    };

    const order = await razorpay.orders.create(options);

    // Store amount consistently in paise to match Razorpay's order unit
    await CoursePurchase.create({
      courseId,
      userId,
      amount: amountInPaise,
      status: "pending",
      razorpayOrderId: order.id,
    });

    return res.status(200).json({
      success: true,
      order,
      key: process.env.RAZORPAY_API_KEY,
    });
  } catch (error) {
    console.error("Create checkout session error:", error);
    return res.status(500).json({
      success: false,
      message: "Error creating Razorpay order",
    });
  }
};

export const verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const userId = req.id;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: "Missing payment verification fields" });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_SECRET_KEY)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const isAuthentic =
      expectedSignature.length === razorpay_signature.length &&
      crypto.timingSafeEqual(
        Buffer.from(expectedSignature, "utf8"),
        Buffer.from(razorpay_signature, "utf8")
      );

    if (!isAuthentic) {
      await CoursePurchase.findOneAndUpdate(
        { razorpayOrderId: razorpay_order_id, userId, status: "pending" },
        { status: "failed" }
      );
      return res.status(400).json({ success: false, message: "Invalid payment signature" });
    }

    // Atomically transition from pending -> completed using schema's exact field name (paymentId)
    const updatedPurchase = await CoursePurchase.findOneAndUpdate(
      { razorpayOrderId: razorpay_order_id, userId, status: "pending" },
      {
        status: "completed",
        paymentId: razorpay_payment_id,
        razorpaySignature: razorpay_signature,
      },
      { new: true }
    );

    if (!updatedPurchase) {
      // Handle idempotent retries if the order was already verified
      const alreadyCompleted = await CoursePurchase.findOne({
        razorpayOrderId: razorpay_order_id,
        userId,
        status: "completed",
      });

      if (alreadyCompleted) {
        return res.status(200).json({
          success: true,
          message: "Payment already verified",
          courseId: alreadyCompleted.courseId,
        });
      }

      return res.status(404).json({ success: false, message: "Purchase record not found" });
    }

    // Enroll student in both User and Course collections atomically
    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $addToSet: { enrolledCourses: updatedPurchase.courseId },
      }),
      Course.findByIdAndUpdate(updatedPurchase.courseId, {
        $addToSet: { enrolledStudents: userId },
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Payment verified successfully",
      courseId: updatedPurchase.courseId,
    });
  } catch (error) {
    console.error("Verify payment error:", error);
    return res.status(500).json({
      success: false,
      message: "Error verifying payment",
    });
  }
};

export const getCourseDetailWithPurchaseStatus = async (req, res) => {
  try {
    const { courseId } = req.params;
    const userId = req.id;

    const [course, purchased] = await Promise.all([
      Course.findById(courseId)
        .populate({ path: "creator" })
        .populate({ path: "lectures" }),
      CoursePurchase.exists({
        userId,
        courseId,
        status: "completed",
      }),
    ]);

    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    return res.status(200).json({
      success: true,
      course,
      purchased: Boolean(purchased),
    });
  } catch (error) {
    console.error("Get course detail with status error:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching course purchase status",
    });
  }
};

export const getAllPurchasedCourse = async (req, res) => {
  try {
    const userId = req.id;

    const purchasedCourse = await CoursePurchase.find({
      userId,
      status: "completed",
    }).populate("courseId");

    return res.status(200).json({
      success: true,
      purchasedCourse,
    });
  } catch (error) {
    console.error("Get all purchased courses error:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching purchased courses",
    });
  }
};