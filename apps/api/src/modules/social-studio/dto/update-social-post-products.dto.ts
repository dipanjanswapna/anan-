import { ArrayMaxSize, ArrayUnique, IsArray, IsString } from "class-validator";

export class UpdateSocialPostProductsDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  productIds!: string[];
}
