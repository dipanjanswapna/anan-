import { ArrayMinSize, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

export class CancelOrderItemDto {
  @IsString()
  @IsNotEmpty()
  orderItemId!: string;

  @IsInt()
  @Min(1)
  @Max(100000)
  quantity!: number;
}

export class CancelOrderDto {
  /**
   * Optional seller sub-orders to cancel. Omit to cancel the whole order
   * (only while every seller order still waits for acceptance).
   * Cannot be combined with `items`.
   */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  sellerOrderIds?: string[];

  /**
   * Optional item quantities to cancel from seller orders that still wait for
   * acceptance. Cannot be combined with `sellerOrderIds`.
   */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CancelOrderItemDto)
  items?: CancelOrderItemDto[];
}
