import { IsPhoneNumber } from "class-validator";

export class DevInboxQueryDto {
  @IsPhoneNumber("BD")
  phone!: string;
}
