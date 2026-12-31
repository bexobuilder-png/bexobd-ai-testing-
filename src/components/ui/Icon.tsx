import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
  Box,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  CreditCard,
  Download,
  Eye,
  Filter,
  Gift,
  Globe,
  GraduationCap,
  HelpCircle,
  Home,
  Info,
  Layers,
  LayoutGrid,
  Lightbulb,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Store,
  Tag,
  Trash2,
  Truck,
  User,
  UserPlus,
  Video,
  Wallet,
} from 'lucide-react';

export type IconName =
  | 'home'
  | 'about'
  | 'info'
  | 'box'
  | 'parcel'
  | 'products'
  | 'grid'
  | 'services'
  | 'gear'
  | 'phone'
  | 'whatsapp'
  | 'mail'
  | 'lock'
  | 'user'
  | 'user-plus'
  | 'calendar'
  | 'shield'
  | 'shield-check'
  | 'bell'
  | 'logout'
  | 'book'
  | 'graduation-cap'
  | 'pencil'
  | 'clipboard'
  | 'certificate'
  | 'seal'
  | 'shopping-cart'
  | 'truck'
  | 'store'
  | 'price-tag'
  | 'chart'
  | 'rocket'
  | 'lightbulb'
  | 'faq'
  | 'question'
  | 'search'
  | 'filter'
  | 'star'
  | 'wallet'
  | 'credit-card'
  | 'play'
  | 'globe'
  | 'arrow-right'
  | 'arrow-left'
  | 'chevron-down'
  | 'chevron-up'
  | 'refresh'
  | 'share'
  | 'copy'
  | 'eye'
  | 'plus'
  | 'trash'
  | 'download'
  | 'sliders'
  | 'gift'
  | 'badge-check'
  | 'facebook'
  | 'youtube'
  | 'instagram'
  | 'telegram'
  | 'sparkles'
  | 'check'
  | 'message';

interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  className?: string;
}

export default function Icon({ name, size = 20, className = '', ...props }: IconProps) {
  const iconProps = {
    size,
    strokeWidth: 1.5,
    className: `inline-block shrink-0 ${className}`.trim(),
    'aria-hidden': true as const,
    ...props,
  };

  switch (name) {
    case 'home':
      return <Home {...iconProps} />;
    case 'about':
    case 'info':
      return <Info {...iconProps} />;
    case 'box':
      return <Box {...iconProps} />;
    case 'parcel':
    case 'products':
      return <Package {...iconProps} />;
    case 'grid':
      return <LayoutGrid {...iconProps} />;
    case 'services':
      return <Layers {...iconProps} />;
    case 'sliders':
      return <SlidersHorizontal {...iconProps} />;
    case 'gear':
      return <Settings {...iconProps} />;
    case 'phone':
      return <Phone {...iconProps} />;
    case 'whatsapp':
      return <MessageCircle {...iconProps} />;
    case 'mail':
      return <Mail {...iconProps} />;
    case 'lock':
      return <Lock {...iconProps} />;
    case 'user':
      return <User {...iconProps} />;
    case 'user-plus':
      return <UserPlus {...iconProps} />;
    case 'calendar':
      return <Calendar {...iconProps} />;
    case 'shield':
      return <Shield {...iconProps} />;
    case 'shield-check':
      return <ShieldCheck {...iconProps} />;
    case 'bell':
      return <Bell {...iconProps} />;
    case 'logout':
      return <LogOut {...iconProps} />;
    case 'book':
      return <BookOpen {...iconProps} />;
    case 'graduation-cap':
      return <GraduationCap {...iconProps} />;
    case 'pencil':
      return <Pencil {...iconProps} />;
    case 'clipboard':
      return <ClipboardCheck {...iconProps} />;
    case 'certificate':
    case 'seal':
      return <Award {...iconProps} />;
    case 'badge-check':
      return <BadgeCheck {...iconProps} />;
    case 'shopping-cart':
      return <ShoppingCart {...iconProps} />;
    case 'truck':
      return <Truck {...iconProps} />;
    case 'store':
      return <Store {...iconProps} />;
    case 'price-tag':
      return <Tag {...iconProps} />;
    case 'chart':
      return <BarChart3 {...iconProps} />;
    case 'rocket':
      return <Rocket {...iconProps} />;
    case 'lightbulb':
      return <Lightbulb {...iconProps} />;
    case 'faq':
    case 'question':
      return <HelpCircle {...iconProps} />;
    case 'search':
      return <Search {...iconProps} />;
    case 'filter':
      return <Filter {...iconProps} />;
    case 'star':
      return <Star {...iconProps} />;
    case 'wallet':
      return <Wallet {...iconProps} />;
    case 'credit-card':
      return <CreditCard {...iconProps} />;
    case 'play':
      return <Play {...iconProps} />;
    case 'globe':
      return <Globe {...iconProps} />;
    case 'arrow-right':
      return <ArrowRight {...iconProps} />;
    case 'arrow-left':
      return <ArrowLeft {...iconProps} />;
    case 'chevron-down':
      return <ChevronDown {...iconProps} />;
    case 'chevron-up':
      return <ChevronUp {...iconProps} />;
    case 'refresh':
      return <RefreshCw {...iconProps} />;
    case 'share':
      return <Share2 {...iconProps} />;
    case 'copy':
      return <Copy {...iconProps} />;
    case 'eye':
      return <Eye {...iconProps} />;
    case 'plus':
      return <Plus {...iconProps} />;
    case 'trash':
      return <Trash2 {...iconProps} />;
    case 'download':
      return <Download {...iconProps} />;
    case 'gift':
      return <Gift {...iconProps} />;
    case 'facebook':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={iconProps.className} aria-hidden="true" {...props}>
          <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
        </svg>
      );
    case 'youtube':
      return <Video {...iconProps} />;
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={iconProps.className} aria-hidden="true" {...props}>
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      );
    case 'telegram':
      return <Send {...iconProps} />;
    case 'sparkles':
      return <Star {...iconProps} />;
    case 'check':
      return <Check {...iconProps} />;
    case 'message':
      return <MessageSquare {...iconProps} />;
    default:
      return <Package {...iconProps} />;
  }
}
