export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      application_entitlements: {
        Row: {
          status: "active" | "inactive" | "cancelled";
          updated_at: string;
          user_id: string;
          valid_until: string | null;
        };
        Insert: {
          status?: "active" | "inactive" | "cancelled";
          updated_at?: string;
          user_id: string;
          valid_until?: string | null;
        };
        Update: {
          status?: "active" | "inactive" | "cancelled";
          updated_at?: string;
          user_id?: string;
          valid_until?: string | null;
        };
        Relationships: [];
      };
      application_events: {
        Row: {
          application_id: string;
          created_at: string;
          details: Json;
          event_type: string;
          id: string;
        };
        Insert: {
          application_id: string;
          created_at?: string;
          details?: Json;
          event_type: string;
          id?: string;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          details?: Json;
          event_type?: string;
          id?: string;
        };
        Relationships: [];
      };
      application_gateway_events: {
        Row: {
          application_id: string | null;
          created_at: string;
          event_type: string;
          id: string;
          idempotency_key: string;
        };
        Insert: {
          application_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          idempotency_key: string;
        };
        Update: {
          application_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          idempotency_key?: string;
        };
        Relationships: [];
      };
      applications: {
        Row: {
          applicant_copy_path: string | null;
          created_at: string;
          credentials_ciphertext: string | null;
          external_user_id: string | null;
          fee_amount_paisa: number | null;
          fee_confirmation_sms_batch_id: string | null;
          fee_request_sms_batch_id: string | null;
          gateway_correlation_id: string;
          id: string;
          job_id: string;
          operations_note: string | null;
          payment_status: string;
          post_code: string | null;
          profile_snapshot: Json;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          applicant_copy_path?: string | null;
          created_at?: string;
          credentials_ciphertext?: string | null;
          external_user_id?: string | null;
          fee_amount_paisa?: number | null;
          fee_confirmation_sms_batch_id?: string | null;
          fee_request_sms_batch_id?: string | null;
          gateway_correlation_id?: string;
          id?: string;
          job_id: string;
          operations_note?: string | null;
          payment_status?: string;
          post_code?: string | null;
          profile_snapshot?: Json;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          applicant_copy_path?: string | null;
          created_at?: string;
          credentials_ciphertext?: string | null;
          external_user_id?: string | null;
          fee_amount_paisa?: number | null;
          fee_confirmation_sms_batch_id?: string | null;
          fee_request_sms_batch_id?: string | null;
          gateway_correlation_id?: string;
          id?: string;
          job_id?: string;
          operations_note?: string | null;
          payment_status?: string;
          post_code?: string | null;
          profile_snapshot?: Json;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      crawl_runs: {
        Row: {
          attempted: number;
          discovered: number;
          errors: Json;
          failed: number;
          finished_at: string | null;
          id: string;
          progress_message: string | null;
          started_at: string;
          status: string;
          succeeded: number;
          triggered_by: string | null;
          updated_at: string;
        };
        Insert: {
          attempted?: number;
          discovered?: number;
          errors?: Json;
          failed?: number;
          finished_at?: string | null;
          id?: string;
          progress_message?: string | null;
          started_at?: string;
          status?: string;
          succeeded?: number;
          triggered_by?: string | null;
          updated_at?: string;
        };
        Update: {
          attempted?: number;
          discovered?: number;
          errors?: Json;
          failed?: number;
          finished_at?: string | null;
          id?: string;
          progress_message?: string | null;
          started_at?: string;
          status?: string;
          succeeded?: number;
          triggered_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      education: {
        Row: {
          created_at: string;
          degree: string | null;
          graduation_year: number | null;
          id: string;
          institution: string | null;
          profile_id: string;
          subject: string | null;
        };
        Insert: {
          created_at?: string;
          degree?: string | null;
          graduation_year?: number | null;
          id?: string;
          institution?: string | null;
          profile_id: string;
          subject?: string | null;
        };
        Update: {
          created_at?: string;
          degree?: string | null;
          graduation_year?: number | null;
          id?: string;
          institution?: string | null;
          profile_id?: string;
          subject?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "education_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      experience: {
        Row: {
          company: string | null;
          created_at: string;
          id: string;
          profile_id: string;
          title: string | null;
          years: number | null;
        };
        Insert: {
          company?: string | null;
          created_at?: string;
          id?: string;
          profile_id: string;
          title?: string | null;
          years?: number | null;
        };
        Update: {
          company?: string | null;
          created_at?: string;
          id?: string;
          profile_id?: string;
          title?: string | null;
          years?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "experience_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      jobs: {
        Row: {
          age_limit: Json | null;
          circular_url: string | null;
          created_at: string;
          deadline: string | null;
          description: string | null;
          education_requirements: Json | null;
          experience_requirements: Json | null;
          external_job_id: string | null;
          id: string;
          organization: string | null;
          parsed_json: Json | null;
          salary: string | null;
          source_url: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          age_limit?: Json | null;
          circular_url?: string | null;
          created_at?: string;
          deadline?: string | null;
          description?: string | null;
          education_requirements?: Json | null;
          experience_requirements?: Json | null;
          external_job_id?: string | null;
          id?: string;
          organization?: string | null;
          parsed_json?: Json | null;
          salary?: string | null;
          source_url?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          age_limit?: Json | null;
          circular_url?: string | null;
          created_at?: string;
          deadline?: string | null;
          description?: string | null;
          education_requirements?: Json | null;
          experience_requirements?: Json | null;
          external_job_id?: string | null;
          id?: string;
          organization?: string | null;
          parsed_json?: Json | null;
          salary?: string | null;
          source_url?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_parse_requests: {
        Row: {
          job_id: string;
          requested_at: string;
          requested_by: string;
        };
        Insert: {
          job_id: string;
          requested_at?: string;
          requested_by: string;
        };
        Update: {
          job_id?: string;
          requested_at?: string;
          requested_by?: string;
        };
        Relationships: [];
      };
      matches: {
        Row: {
          created_at: string;
          eligibility_status: string;
          explanation: string | null;
          id: string;
          job_id: string;
          reasons: Json | null;
          score: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          eligibility_status: string;
          explanation?: string | null;
          id?: string;
          job_id: string;
          reasons?: Json | null;
          score?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          eligibility_status?: string;
          explanation?: string | null;
          id?: string;
          job_id?: string;
          reasons?: Json | null;
          score?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "matches_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          age: number | null;
          created_at: string;
          dob: string | null;
          extracted_resume_text: string | null;
          full_name: string | null;
          id: string;
          location: string | null;
          parsed_json: Json | null;
          resume_path: string | null;
          skills: string[] | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          age?: number | null;
          created_at?: string;
          dob?: string | null;
          extracted_resume_text?: string | null;
          full_name?: string | null;
          id?: string;
          location?: string | null;
          parsed_json?: Json | null;
          resume_path?: string | null;
          skills?: string[] | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          age?: number | null;
          created_at?: string;
          dob?: string | null;
          extracted_resume_text?: string | null;
          full_name?: string | null;
          id?: string;
          location?: string | null;
          parsed_json?: Json | null;
          resume_path?: string | null;
          skills?: string[] | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      saved_jobs: {
        Row: {
          applied: boolean;
          created_at: string;
          id: string;
          job_id: string;
          user_id: string;
        };
        Insert: {
          applied?: boolean;
          created_at?: string;
          id?: string;
          job_id: string;
          user_id: string;
        };
        Update: {
          applied?: boolean;
          created_at?: string;
          id?: string;
          job_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "saved_jobs_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      resume_parse_requests: {
        Row: {
          id: number;
          requested_at: string;
          user_id: string;
        };
        Insert: {
          id?: number;
          requested_at?: string;
          user_id: string;
        };
        Update: {
          id?: number;
          requested_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      claim_job_parse_request: {
        Args: { p_job_id: string; p_user_id: string };
        Returns: boolean;
      };
      claim_resume_parse_request: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
