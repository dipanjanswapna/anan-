import type { Request } from "express";
import { ProductImagesController } from "./product-images.controller";

/**
 * Route wiring for the streaming direct upload (KI-076): the raw request
 * (body is the image bytes) must reach the service untouched.
 */
describe("streaming direct upload routes (KI-076)", () => {
  function fakeRequest() {
    return { headers: {}, query: {} } as unknown as Request;
  }

  it("sends the raw request to the service for the seller route", () => {
    const service = { directUploadStream: jest.fn(() => ({ ok: true })) };
    const controller = new ProductImagesController(service as never);
    const request = fakeRequest();
    controller.directUploadStream(undefined, "p1", request);
    expect(service.directUploadStream).toHaveBeenCalledWith(undefined, "p1", request, false);
  });

  it("sends the raw request for the admin route with asAdmin=true", () => {
    const service = { directUploadStream: jest.fn(() => ({ ok: true })) };
    const controller = new ProductImagesController(service as never);
    const request = fakeRequest();
    controller.adminDirectUploadStream(undefined, "p1", request);
    expect(service.directUploadStream).toHaveBeenCalledWith(undefined, "p1", request, true);
  });
});
