import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class NewVariantDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Variant size cannot be empty' })
  @MaxLength(50)
  size!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Variant color cannot be empty' })
  @MaxLength(50)
  color!: string;

  @IsInt({ message: 'Stock must be a whole number' })
  @Min(0, { message: 'Stock cannot be negative' })
  stock!: number;
}

export class VariantStockDto {
  @IsString()
  id!: string;

  @IsInt({ message: 'Stock must be a whole number' })
  @Min(0, { message: 'Stock cannot be negative' })
  stock!: number;

  /** Stock the client saw when it opened the product; the bot may have sold some since. */
  @IsInt({ message: 'Expected stock must be a whole number' })
  @Min(0)
  expectedStock!: number;
}

export class VariantChangesDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => NewVariantDto)
  create?: NewVariantDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => VariantStockDto)
  update?: VariantStockDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  delete?: string[];
}

export class UpdateProductDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Product name cannot be empty' })
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Category cannot be empty' })
  @MaxLength(100)
  category?: string;

  /** Empty string clears the brand. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string;

  /** Full replacement list: existing image URLs to keep plus new data URLs. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  images?: string[];

  /** Empty string clears the description. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** Applied to every variant; leave out to keep the current prices. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 }, { message: 'Price must be a number' })
  @IsPositive({ message: 'Price must be greater than 0' })
  price?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => VariantChangesDto)
  variants?: VariantChangesDto;
}
