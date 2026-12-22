import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  MaxLength,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Unlike `IsOptional`, rejects an explicit null, which no field here accepts. */
const MayBeOmitted = () => ValidateIf((_object, value) => value !== undefined);

/** Keep values inside the int4 and Decimal(10,2) columns. */
const MAX_STOCK = 1_000_000;
const MAX_PRICE = 99_999_999.99;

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
  @Max(MAX_STOCK, { message: `Stock cannot exceed ${MAX_STOCK}` })
  stock!: number;
}

export class VariantStockDto {
  @IsString()
  id!: string;

  @IsInt({ message: 'Stock must be a whole number' })
  @Min(0, { message: 'Stock cannot be negative' })
  @Max(MAX_STOCK, { message: `Stock cannot exceed ${MAX_STOCK}` })
  stock!: number;

  /** Stock the client saw when it opened the product; the bot may have sold some since. */
  @IsInt({ message: 'Expected stock must be a whole number' })
  @Min(0)
  expectedStock!: number;
}

export class VariantChangesDto {
  @MayBeOmitted()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => NewVariantDto)
  create?: NewVariantDto[];

  @MayBeOmitted()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => VariantStockDto)
  update?: VariantStockDto[];

  @MayBeOmitted()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  delete?: string[];
}

export class UpdateProductDto {
  @MayBeOmitted()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Product name cannot be empty' })
  @MaxLength(200)
  name?: string;

  @MayBeOmitted()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Category cannot be empty' })
  @MaxLength(100)
  category?: string;

  /** Empty string clears the brand. */
  @MayBeOmitted()
  @IsString()
  @MaxLength(100)
  brand?: string;

  /** Full replacement list: existing image URLs to keep plus new data URLs. */
  @MayBeOmitted()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  images?: string[];

  /** Empty string clears the description. */
  @MayBeOmitted()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** Applied to every variant; leave out to keep the current prices. */
  @MayBeOmitted()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 }, { message: 'Price must be a number' })
  @IsPositive({ message: 'Price must be greater than 0' })
  @Max(MAX_PRICE, { message: `Price cannot exceed ${MAX_PRICE}` })
  price?: number;

  @MayBeOmitted()
  @ValidateNested()
  @Type(() => VariantChangesDto)
  variants?: VariantChangesDto;
}
