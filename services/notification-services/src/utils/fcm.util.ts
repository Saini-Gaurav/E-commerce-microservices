import { initializeApp, cert } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import path from "path";
import fs from "fs";

const serviceAccountPath = path.resolve(
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    "./keys/firebase-service-account.json"
);

const serviceAccount = JSON.parse(
  fs.readFileSync(serviceAccountPath, "utf8")
);

initializeApp({
  credential: cert(serviceAccount),
});

export async function sendPushNotification(
  token: string,
  title: string,
  body: string,
  data?: Record<string, string>
): Promise<{ success: boolean; invalidToken: boolean }> {
  try {
    const messageId = await getMessaging().send({
      token,
      notification: {
        title,
        body,
      },
      data,
    });


    console.log("FCM message sent:", messageId);

    return {
      success: true,
      invalidToken: false,
    };
  } catch (err: any) {
    const invalidToken =
      err?.code === "messaging/registration-token-not-registered" ||
      err?.code === "messaging/invalid-registration-token";

    console.error("FCM send failed:", err?.code || err);

    return {
      success: false,
      invalidToken,
    };
  }
}
