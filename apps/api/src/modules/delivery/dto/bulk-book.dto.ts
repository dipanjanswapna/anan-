import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsString, Length } from "class-validator";

export class BulkBookDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  orderIds!: string[];

  @IsIn(["PATHAO", "STEADFAST", "REDX", "CARRYBEE", "PAPERFLY", "ECOURIER"])
  provider!: "PATHAO" | "STEADFAST" | "REDX" | "CARRYBEE" | "PAPERFLY" | "ECOURIER";
}
