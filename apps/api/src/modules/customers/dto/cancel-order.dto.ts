import { ArrayMinSize, IsArray, IsOptional, IsString } from "class-validator";

export class CancelOrderDto {
  /**
   * Optional seller sub-orders to cancel. Omit to cancel the whole order
   * (only while every seller order still waits for acceptance).
   */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  sellerOrderIds?: string[];
}
