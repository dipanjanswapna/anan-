import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { OtpPurpose, Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { OtpService } from "../auth/otp.service";
import { checkPasswordStrength, hashPassword } from "../auth/password";
import { SellerOnboardingService } from "./seller-onboarding.service";
import { CreateSellerApplicationDto } from "./dto/create-seller-application.dto";

@Injectable()
export class SellerApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly onboarding: SellerOnboardingService,
  ) {}

  async create(input: CreateSellerApplicationDto) {
    const email = input.email.trim().toLowerCase();
    const phone = input.phone?.trim() || null;
    const settings = await this.onboarding.enforceCapacityAndDuplicates({
      email,
      phone: phone ?? "",
      businessCategorySlug: input.businessCategorySlug ?? null,
    });

    // Phone required enforcement
    if (settings.phoneRequired && !phone) {
      throw new ConflictException("Phone number is required for seller applications.");
    }

    // The seller chooses their sign-in password now; login stays blocked until
    // an admin approves the application and copies the hash to the seller User.
    const strength = checkPasswordStrength(input.password, email);
    if (!strength.ok) throw new BadRequestException(strength.message);
    const passwordHash = await hashPassword(input.password);

    // Conditional OTP verification
    if (settings.phoneRequired && settings.otpEnabled) {
      if (!phone) throw new ConflictException("Phone number is required for seller applications.");
      if (!input.code) {
        throw new ConflictException("SMS OTP verification is required.");
      }
      await this.otp.consume(phone, OtpPurpose.PHONE_VERIFICATION, input.code);
    }

    const baseSlug = input.storeName
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "store";
    const storeSlug = `${baseSlug}-${randomBytes(3).toString("hex")}`;

    try {
      const application = await this.prisma.$transaction(async (tx) => {
        // Atomic capacity re-check inside transaction
        const pending = await tx.sellerApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } });
        if (pending >= settings.maxPending) {
          throw new ConflictException("Application capacity reached. Please join the waiting list.");
        }
        return tx.sellerApplication.create({
          data: {
            contactName: input.contactName.trim(),
            email,
            phone: phone ?? null,
            storeName: input.storeName.trim(),
            storeSlug,
            businessType: input.businessType.trim(),
            businessCategorySlug: input.businessCategorySlug?.trim() || null,
            phoneVerifiedAt: settings.phoneRequired && settings.otpEnabled && phone ? new Date() : null,
            message: input.message?.trim() || null,
            passwordHash,
          },
          select: { id: true, storeName: true, status: true, createdAt: true },
        });
      }, { isolationLevel: "Serializable" });

      return {
        message: settings.phoneRequired && settings.otpEnabled
          ? "Your seller application has been received. Your number is verified and our team will review it."
          : "Your seller application has been received and our team will review it.",
        application,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An application already exists for this email address or phone number.");
      }
      throw error;
    }
  }
}
