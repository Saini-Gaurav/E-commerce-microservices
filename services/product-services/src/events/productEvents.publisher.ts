import { kafka, PRODUCT_EVENTS_TOPIC } from "./kafka";
import { ProductResponse } from "../services/product.service";

const producer = kafka.producer();
let isConnected = false;

export async function connectProducer(): Promise<void> {
  await producer.connect();
  isConnected = true;
  console.log("Kafka producer connected");
}

export async function publishProductUpserted(product: ProductResponse): Promise<void> {
  if (!isConnected) return; 
  await producer.send({
    topic: PRODUCT_EVENTS_TOPIC,
    messages: [{
      key: product.id, 
      value: JSON.stringify({ eventType: "PRODUCT_UPSERTED", product }),
    }],
  });
}

export async function publishProductDeleted(productId: string): Promise<void> {
  if (!isConnected) return;
  await producer.send({
    topic: PRODUCT_EVENTS_TOPIC,
    messages: [{
      key: productId,
      value: JSON.stringify({ eventType: "PRODUCT_DELETED", productId }),
    }],
  });
}

export async function disconnectProducer(): Promise<void> {
  await producer.disconnect();
  isConnected = false;
  console.log("Kafka producer disconnected");
}