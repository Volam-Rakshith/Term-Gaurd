import type { PolicySample } from '../types'

export const POLICY_SAMPLES: PolicySample[] = [
  {
    id: 'social',
    title: 'Predatory Social App',
    subtitle: 'A little too social with your data',
    badge: 'HIGH RISK',
    tone: 'danger',
    text: `By using BlinkUp, you grant us a worldwide, perpetual, irrevocable, royalty-free license to use, reproduce, modify, and distribute any content you upload. We may sell, rent, or share your personal information, precise location, contacts, and usage history with advertising partners and data brokers.\n\nYour subscription renews automatically every month. All payments are non-refundable, including unused time after cancellation. You must cancel at least 30 days before your renewal date.\n\nAny dispute must be resolved through binding individual arbitration. You waive your right to participate in a class action or jury trial.\n\nWe may suspend or permanently terminate your account at any time, for any reason, without notice or refund. We may change these terms without notifying you, and continued use means you accept the changes.`,
  },
  {
    id: 'streaming',
    title: 'Auto-Renewing Streaming Trap',
    subtitle: 'The free trial that is hard to leave',
    badge: 'WATCH BILLING',
    tone: 'caution',
    text: `Your 7-day trial converts to a paid annual plan unless you cancel at least 48 hours before it ends. We will charge the payment method on file automatically at the then-current price.\n\nPayments are non-refundable, including for partial billing periods, accidental purchases, or service interruptions. Cancelling stops future renewals but does not refund the current term.\n\nWe may change the subscription price with 15 days' notice. If you continue using the service after the new price takes effect, you agree to pay it.\n\nYou can cancel from Account Settings. We collect viewing history to personalize recommendations, and you may turn off personalization at any time.`,
  },
  {
    id: 'opensource',
    title: 'Privacy-First Open Source App',
    subtitle: 'A calmer set of terms to test against',
    badge: 'USER-FRIENDLY',
    tone: 'safe',
    text: `We do not sell your personal information. The app stores your notes locally on your device and sends no analytics unless you explicitly opt in.\n\nYou can export or permanently delete your account data at any time from Settings. We use end-to-end encryption for synced content, and we never use private content to train machine-learning models.\n\nThe service is provided under the MIT License. You may stop using it at any time, and there are no subscriptions or cancellation fees.\n\nIf we make a material privacy change, we will provide at least 30 days' notice. You may reject the change by closing your account and exporting your data first.`,
  },
]
