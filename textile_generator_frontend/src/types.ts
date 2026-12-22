export type StyleId = 'bandhani' | 'batik' | 'ikat' | 'block_print' | 'paisley';

export type BandhaniPattern = 'leheriya' | 'shikari' | 'mothra' | 'rajasthani_tie' | 'mandala';
export type BatikPattern = 'geometric_batik' | 'floral_batik' | 'traditional_batik' | 'wax_resist' | 'crackle';
export type IkatPattern = 'striped_ikat' | 'diamond_ikat' | 'blurred_motif' | 'traditional_ikat' | 'woven_pattern';
export type BlockPrintPattern = 'jaipuri_floral' | 'ajrakh_star' | 'buta_stamp' | 'geometric_lattice';
export type PaisleyPattern = 'royal_paisley' | 'floral_buta' | 'zardozi_swirl';

export type PatternId = BandhaniPattern | BatikPattern | IkatPattern | BlockPrintPattern | PaisleyPattern;

export interface StyleOption {
  id: StyleId;
  name: string;
  icon: string;
  description: string;
  patterns?: { id: PatternId; name: string; description: string }[];
}

export interface PatternOption {
  id: PatternId;
  name: string;
  description: string;
}

export interface GenerationRequest {
  prompt: string;
  style: StyleId;
  pattern?: PatternId;
  color_1?: string | null;
  color_2?: string | null;
  seed?: number | null;
  num_inference_steps?: number;
  reference_image?: string | null;
  exact_colours?: boolean;
}

export interface GenerationStatus {
  id: number;
  status: 'processing' | 'completed' | 'failed';
  prompt: string;
  style: StyleId;
  pattern?: PatternId | null;
  color_1?: string | null;
  color_2?: string | null;
  seed?: number | null;
  steps?: number | null;
  image_url?: string | null;
  error_message?: string | null;
  created_at?: string;
  completed_at?: string | null;
  // measured on the server for this exact image
  model_used?: string | null;
  device?: string | null;
  gen_time_ms?: number | null;
  seam_score?: number | null;
  variant?: string | null;
  rating?: number | null;
  parent_id?: number | null;
  exact_colours?: boolean | null;
  size?: number | null;
  clip_score?: number | null;
  kind?: 'original' | 'colourway' | 'hd';
  fallback?: boolean;
}

export interface User {
  id: number;
  username: string;
  email: string;
  created_at: string;
}

export interface ApiHealth {
  status: string;
  backend: 'diffusion' | 'cloudflare' | 'procedural';
  model_id: string | null;
  model_loaded: boolean;
  device: string;
  load_error: string | null;
  demo_login?: boolean;
}

export interface ModelStats {
  model: string;
  count: number;
  avg_time_ms: number;
  avg_seam_score: number | null;
}

export interface PaletteColour {
  hex: string;
  coverage: number;
}

export interface LearningStyle {
  style: StyleId;
  ratings: number;
  best: string | null;
  variants: { variant: string; likes: number; dislikes: number; ratings: number; preference: number }[];
}

export type RepeatLayout = 'block' | 'half_drop' | 'half_brick' | 'mirror';
