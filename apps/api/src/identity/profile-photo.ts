import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import sharp from 'sharp';

const prefix = 'data:image/jpeg;base64,';
const maxBytes = 256 * 1024;
const maxLength = prefix.length + 4 * Math.ceil(maxBytes / 3);

@ApiSchema({ name: 'ProfilePhotoInput' })
export class ProfilePhotoInputDto {
  @ApiProperty({ type: String, maxLength })
  @IsString()
  @MaxLength(maxLength)
  photo!: string;
}

@ApiSchema({ name: 'ProfilePhoto' })
export class ProfilePhotoDto {
  @ApiProperty({ type: String, nullable: true })
  photo!: string | null;
}

export function profilePhoto(bytes: Buffer | null): ProfilePhotoDto {
  return { photo: bytes === null ? null : prefix + bytes.toString('base64') };
}

export async function normalizeProfilePhoto(value: string): Promise<Buffer> {
  if (!value.startsWith(prefix) || value.length > maxLength) throw new BadRequestException();
  const base64 = value.slice(prefix.length);
  const bytes = Buffer.from(base64, 'base64');
  if (
    !bytes.length ||
    bytes.length > maxBytes ||
    bytes.toString('base64') !== base64 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8
  )
    throw new BadRequestException();
  try {
    const image = sharp(bytes, { limitInputPixels: 1024 * 1024, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== 'jpeg' || metadata.width > 1024 || metadata.height > 1024)
      throw new BadRequestException();
    // Decode and re-encode so uploaded metadata (including GPS) never reaches storage.
    return await image
      .autoOrient()
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new BadRequestException();
  }
}
