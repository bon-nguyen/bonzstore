import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'Email đăng nhập hợp lệ',
    example: 'name@bonzstore.com',
  })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @IsNotEmpty({ message: 'Email không được để trống' })
  @MaxLength(128, { message: 'Email không được vượt quá 128 ký tự' })
  email: string;

  @ApiProperty({
    description: 'Mật khẩu tài khoản (không gợi ý mật khẩu mẫu)',
    example: '********',
  })
  @IsString()
  @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  @MaxLength(128, { message: 'Mật khẩu không được vượt quá 128 ký tự' })
  password: string;

  @ApiPropertyOptional({
    description: 'Mã định danh phiên CAPTCHA (bắt buộc sau khi đăng nhập sai nhiều lần)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  captchaId?: string;

  @ApiPropertyOptional({
    description: 'Mã xác thực CAPTCHA người dùng nhập',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  captchaAnswer?: string;

  @ApiPropertyOptional({
    description: 'Trường bẫy bot (honeypot) — người dùng thật luôn để trống',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  website?: string;
}
