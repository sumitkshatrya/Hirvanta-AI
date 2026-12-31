import { checkGmail } from '../services/IntegrationHealth';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { Organization } from '../models/Organization';
import { AutomationSettings } from '../models/AutomationSettings';
import { EmailAccount } from '../models/EmailAccount';
import { config } from '../config';
import { GoogleOAuthService } from '../services/GoogleOAuthService';
import { logger } from '../utils/logger';
import { RegisterSchema, LoginSchema, UserRole } from '@hirvanta/shared';
import { AuthenticatedRequest } from '../middleware/auth';
import { logAuditEvent } from '../middleware/audit';

export class AuthController {
  public static async register(req: Request, res: Response): Promise<void> {
    const validated = RegisterSchema.parse(req.body);

    const existing = await User.findOne({ email: validated.email.toLowerCase() });
    if (existing) {
      res.status(409).json({ success: false, message: 'An account with this email already exists' });
      return;
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(validated.password, salt);

    const role: UserRole = validated.organizationName ? 'saas_customer' : 'individual';

    const user = await User.create({
      fullName: validated.fullName,
      email: validated.email.toLowerCase(),
      passwordHash,
      role,
      subscriptionTier: 'starter',
      isActive: true,
      lastLoginAt: new Date(),
    });

    if (validated.organizationName) {
      const slugBase = validated.organizationName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const org = await Organization.create({
        name: validated.organizationName,
        slug: `${slugBase || 'org'}-${user._id.toString().slice(-6)}`,
        ownerId: user._id,
        subscriptionTier: 'pro',
      });
      user.organizationId = org._id as any;
      await user.save();
    }

    // Initialize default automation settings (autopilot disabled until user authorizes in onboarding/settings)
    await AutomationSettings.create({
      userId: user._id,
      organizationId: user.organizationId,
      enabled: false,
      autoApplyThreshold: 75,
      dailyApplicationLimit: 30,
      dailyEmailOutreachLimit: 15,
      dailyWhatsAppLimit: 10,
      notificationEmail: user.email,
    });

    const token = jwt.sign(
      { userId: user._id.toString(), role: user.role, organizationId: user.organizationId?.toString() },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as any }
    );

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        subscriptionTier: user.subscriptionTier,
        organizationId: user.organizationId,
      },
    });
  }

  public static async login(req: Request, res: Response): Promise<void> {
    const validated = LoginSchema.parse(req.body);

    const user = await User.findOne({ email: validated.email.toLowerCase() });
    if (!user || !user.isActive) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    const isMatch = await bcrypt.compare(validated.password, user.passwordHash);
    if (!isMatch) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = jwt.sign(
      { userId: user._id.toString(), role: user.role, organizationId: user.organizationId?.toString() },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as any }
    );

    await logAuditEvent(
      {
        userId: user._id.toString(),
        organizationId: user.organizationId?.toString(),
        ip: req.ip,
        socket: req.socket,
        headers: req.headers,
      } as any,
      'USER_LOGIN',
      'User',
      user._id.toString()
    );

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        subscriptionTier: user.subscriptionTier,
        organizationId: user.organizationId,
      },
    });
  }

  public static async getMe(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    res.json({
      success: true,
      user: {
        id: req.user._id,
        fullName: req.user.fullName,
        email: req.user.email,
        role: req.user.role,
        subscriptionTier: req.user.subscriptionTier,
        organizationId: req.user.organizationId,
        avatarUrl: req.user.avatarUrl,
        createdAt: req.user.createdAt,
      },
    });
  }

  public static async getGoogleAuthUrl(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const userId = req.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Authentication required' });
        return;
      }
      // Sign OAuth state JWT to prevent CSRF / account takeover
      const signedState = jwt.sign({ userId, purpose: 'gmail_oauth' }, config.jwtSecret, { expiresIn: '15m' });
      const authUrl = GoogleOAuthService.getInstance().getAuthUrl(signedState, req.query.mode === 'readonly');
      res.json({ success: true, authUrl });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  }

  public static async revokeGoogle(req: AuthenticatedRequest, res: Response) {
    const accounts = await EmailAccount.find({ userId: req.userId, provider: 'gmail', isActive: true });
    const revoked = await Promise.allSettled(accounts.map(async account => {
      await EmailAccount.updateOne({ _id: account._id, userId: req.userId }, {
        $set: { isActive: false, isVerified: false },
        $unset: { accessTokenEncrypted: 1, refreshTokenEncrypted: 1, tokenExpiresAt: 1 },
      });
      await GoogleOAuthService.getInstance().clientFromAccount(account).revokeCredentials();
    }));
    res.json({ success: revoked.every(item => item.status === 'fulfilled') });
  }

  public static async getGoogleStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const account = await EmailAccount.findOne({
        userId: req.userId,
        provider: 'gmail',
        isActive: true,
        isVerified: true,
      });

      if (account) {
        res.json({
          success: true,
          ...(await checkGmail(account)),
          email: account.emailAddress,
          lastSyncedAt: account.lastSyncedAt || null,
        });
      } else {
        res.json({ success: true, connected: false });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  }

  public static async handleGoogleCallback(req: Request, res: Response): Promise<void> {
    const code = req.query.code as string;
    const stateToken = req.query.state as string;

    if (!code || !stateToken) {
      res.status(400).send('Missing authorization code or state in Google callback.');
      return;
    }

    try {
      const decoded = jwt.verify(stateToken, config.jwtSecret) as { userId: string; purpose: string };
      if (!decoded?.userId || decoded.purpose !== 'gmail_oauth') {
        res.status(400).send('Invalid OAuth state parameter.');
        return;
      }

      await GoogleOAuthService.getInstance().handleCallback(code, decoded.userId);
      const redirectUrl = config.frontendUrl + '/integrations?google=connected';
      res.redirect(redirectUrl);
    } catch (err: any) {
      logger.error(`Google OAuth callback error: ${err.message}`);
      res.status(400).send(`Google OAuth Authorization Error: ${err.message}`);
    }
  }
}
