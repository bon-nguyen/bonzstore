import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Get('captcha')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({
    summary: 'Tạo mã xác thực CAPTCHA (SVG Base64, dùng 1 lần, có thời hạn)',
  })
  getCaptcha(@Req() req: Request) {
    return this.authService.getCaptchaChallenge(extractClientIp(req));
  }

  @Public()
  @Get('login-security-status')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({
    summary:
      'Kiểm tra trạng thái bảo vệ đăng nhập theo IP (yêu cầu CAPTCHA / thời gian khóa tạm thời)',
  })
  getLoginSecurityStatus(@Req() req: Request) {
    return this.authService.getLoginSecurityStatus(extractClientIp(req));
  }

  @Public()
  @Post('admin/login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({
    summary:
      'Đăng nhập vào trang quản trị Admin Dashboard (kiểm tra quyền Admin, chống Brute-Force & CAPTCHA)',
  })
  async adminLogin(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, true, {
      ip: extractClientIp(req),
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({ summary: 'Đăng nhập người dùng (Web Storefront / Chung)' })
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, false, {
      ip: extractClientIp(req),
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @Post('register')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({ summary: 'Đăng ký tài khoản khách hàng mới' })
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, extractClientIp(req));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({ summary: 'Làm mới Access Token bằng Refresh Token' })
  async refresh(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    return this.authService.refreshTokens(
      dto.refreshToken,
      extractClientIp(req),
    );
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @ApiOperation({ summary: 'Đăng xuất và thu hồi Refresh Token' })
  async logout(@Body() body: { refreshToken?: string }) {
    return this.authService.logout(body?.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @ApiOperation({
    summary: 'Lấy thông tin tài khoản hiện tại cùng Role & Permissions',
  })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.id);
  }
}
