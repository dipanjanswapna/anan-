import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, Length } from "class-validator";

export class CreatePickupBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  shipmentIds!: string[];

  @IsOptional()
  @IsString()
  @Length(1, 40)
  pickupAddressId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;
}

export class HandoverPickupBatchDto {
  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;
}
