import { ConflictException, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { SocialStudioService } from "./social-studio.service";
import { PrismaService } from "../../database/prisma.service";
import { SocialMediaStorageService } from "./social-media-storage.service";

const token = "a".repeat(48);
const tokenHash = createHash("sha256").update(token).digest("hex");
const creatorId = "creator-profile-1";
const postId = "post-1";
const mediaKey = `social/quarantine/${creatorId}/123e4567-e89b-12d3-a456-426614174000.jpg`;

describe("SocialStudioService creator private preview", () => {
  const prisma = {
    customerSession: { findFirst: jest.fn(), updateMany: jest.fn() },
    creatorProfile: { findUnique: jest.fn() },
    socialPost: { findFirst: jest.fn() },
  };
  const media = { createQuarantinePreviewUrl: jest.fn() };
  let service: SocialStudioService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.customerSession.findFirst.mockResolvedValue({ id: "session-1", userId: "user-1" });
    prisma.customerSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.creatorProfile.findUnique.mockResolvedValue({ id: creatorId });
    prisma.socialPost.findFirst.mockResolvedValue({
      id: postId, status: "DRAFT", mediaType: "IMAGE", mediaUrl: `https://cdn.example.test/${mediaKey}`,
    });
    media.createQuarantinePreviewUrl.mockResolvedValue("https://bucket.s3.us-east-1.amazonaws.com/private?X-Amz-Signature=temporary");
    service = new SocialStudioService(prisma as unknown as PrismaService, media as unknown as SocialMediaStorageService);
  });

  it("returns a short-lived private preview for the creator's own draft", async () => {
    await expect(service.creatorPostPreview(`Bearer ${token}`, postId)).resolves.toEqual({
      id: postId, mediaType: "IMAGE",
      previewUrl: "https://bucket.s3.us-east-1.amazonaws.com/private?X-Amz-Signature=temporary",
      expiresInSeconds: 60,
    });
    expect(prisma.customerSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tokenHash }),
    }));
    expect(prisma.socialPost.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: postId, creatorProfileId: creatorId },
    }));
    expect(media.createQuarantinePreviewUrl).toHaveBeenCalledWith(mediaKey);
  });

  it("returns not found for another creator's post without requesting a preview", async () => {
    prisma.socialPost.findFirst.mockResolvedValue(null);
    await expect(service.creatorPostPreview(`Bearer ${token}`, postId)).rejects.toBeInstanceOf(NotFoundException);
    expect(media.createQuarantinePreviewUrl).not.toHaveBeenCalled();
  });

  it.each(["PENDING_REVIEW", "APPROVED", "REMOVED"])("rejects non-draft status %s", async (status) => {
    prisma.socialPost.findFirst.mockResolvedValue({
      id: postId, status, mediaType: "IMAGE", mediaUrl: `https://cdn.example.test/${mediaKey}`,
    });
    await expect(service.creatorPostPreview(`Bearer ${token}`, postId)).rejects.toBeInstanceOf(ConflictException);
    expect(media.createQuarantinePreviewUrl).not.toHaveBeenCalled();
  });

  it("rejects a quarantine key outside the authenticated creator's namespace", async () => {
    const foreignKey = mediaKey.replace(creatorId, "another-creator");
    prisma.socialPost.findFirst.mockResolvedValue({
      id: postId, status: "DRAFT", mediaType: "IMAGE", mediaUrl: `https://cdn.example.test/${foreignKey}`,
    });
    await expect(service.creatorPostPreview(`Bearer ${token}`, postId)).rejects.toBeInstanceOf(ConflictException);
    expect(media.createQuarantinePreviewUrl).not.toHaveBeenCalled();
  });

  it("rejects media type and extension mismatches", async () => {
    prisma.socialPost.findFirst.mockResolvedValue({
      id: postId, status: "DRAFT", mediaType: "VIDEO", mediaUrl: `https://cdn.example.test/${mediaKey}`,
    });
    await expect(service.creatorPostPreview(`Bearer ${token}`, postId)).rejects.toBeInstanceOf(ConflictException);
    expect(media.createQuarantinePreviewUrl).not.toHaveBeenCalled();
  });
});
