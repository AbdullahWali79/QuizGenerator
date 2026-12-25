export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Array<Json>

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admins: {
        Row: {
          active: boolean
          created_at: string
          display_name: string
          email: string
          logo: string
          watermark: string
          blocked_features: Array<string>
          hide_student_watermark: boolean
          hide_app_branding: boolean
          package_quiz_limit: number | null
          package_student_limit: number | null
          package_ai_limit: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          display_name?: string
          email: string
        }
        Update: {
          active?: boolean
          created_at?: string
          display_name?: string
          email?: string
        }
        Relationships: []
      }
      package_payments: {
        Row: {
          account_holder: string
          admin_email: string
          amount: number
          bank_name: string
          created_at: string
          ends_at: string | null
          id: string
          plan: string
          review_note: string
          reviewed_at: string | null
          starts_at: string | null
          status: string
          transaction_id: string
        }
        ComputedFields: never
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      app_config: {
        Row: {
          id: number
          super_admin_email: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          super_admin_email: string
        }
        Update: {
          id?: number
          super_admin_email?: string
        }
        Relationships: []
      }
      attempts: {
        Row: {
          answers: NonNullable<Json>
          email: string
          id: string
          justifications: NonNullable<Json>
          quiz_id: string
          roll_number: string
          score: number
          student_name: string
          submitted_at: string
          marks: number | null
          max_marks: number | null
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          email: string
          id?: string
          justifications?: NonNullable<Json>
          quiz_id: string
          roll_number: string
          score?: number
          student_name: string
          submitted_at?: string
          total?: number
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          email?: string
          id?: string
          justifications?: NonNullable<Json>
          quiz_id?: string
          roll_number?: string
          score?: number
          student_name?: string
          submitted_at?: string
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_focus_violations: {
        Row: {
          email: string
          event_type: string
          id: string
          occurred_at: string
          question_index: number | null
          quiz_id: string
          roll_number: string
          student_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email: string
          event_type: string
          id?: string
          occurred_at?: string
          question_index?: number | null
          quiz_id: string
          roll_number: string
          student_name: string
          user_id: string
        }
        Update: {
          email?: string
          event_type?: string
          id?: string
          occurred_at?: string
          question_index?: number | null
          quiz_id?: string
          roll_number?: string
          student_name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_focus_violations_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_student_sessions: {
        Row: {
          attempt_number: number
          email: string
          last_seen_at: string
          question_indices: NonNullable<Json>
          quiz_id: string
          requested_at: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          roll_number: string
          session_token: string
          started_at: string | null
          status: string
          student_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_number?: number
          email: string
          last_seen_at?: string
          question_indices?: NonNullable<Json>
          quiz_id: string
          requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          roll_number: string
          session_token?: string
          started_at?: string | null
          status?: string
          student_name: string
          user_id: string
        }
        Update: {
          attempt_number?: number
          email?: string
          last_seen_at?: string
          question_indices?: NonNullable<Json>
          quiz_id?: string
          requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          roll_number?: string
          session_token?: string
          started_at?: string | null
          status?: string
          student_name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_student_sessions_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      question_bank: {
        Row: {
          admin_email: string
          answer: number
          chapter: string
          created_at: string
          id: string
          question: NonNullable<Json>
          subject: string
        }
        ComputedFields: never
        // Written only through bank_save().
        Insert: Record<PropertyKey, never>
        Update: Record<PropertyKey, never>
        Relationships: []
      }
      quizzes: {
        Row: {
          admin_email: string
          answer_key: NonNullable<Json>
          created_at: string
          duration_minutes: number
          file_deleted: boolean
          id: string
          question_count: number
          negative_marks: number
          certificate_percent: number | null
          question_seconds: number
          questions: NonNullable<Json>
          questions_per_attempt: number | null
          requires_justification: boolean
          shuffle_options: boolean
          shuffle_questions: boolean
          started_at: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          admin_email?: string
          answer_key?: NonNullable<Json>
          created_at?: string
          duration_minutes?: number
          file_deleted?: boolean
          id?: string
          question_count?: number
          negative_marks?: number
          certificate_percent?: number | null
          question_seconds?: number
          questions?: NonNullable<Json>
          questions_per_attempt?: number | null
          requires_justification?: boolean
          shuffle_options?: boolean
          shuffle_questions?: boolean
          started_at?: string | null
          status?: string
          title: string
        }
        Update: {
          admin_email?: string
          answer_key?: NonNullable<Json>
          created_at?: string
          duration_minutes?: number
          file_deleted?: boolean
          id?: string
          question_count?: number
          negative_marks?: number
          certificate_percent?: number | null
          question_seconds?: number
          questions?: NonNullable<Json>
          questions_per_attempt?: number | null
          requires_justification?: boolean
          shuffle_options?: boolean
          shuffle_questions?: boolean
          started_at?: string | null
          status?: string
          title?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      current_email: { Args: Record<PropertyKey, never>; Returns: string }
      finalize_quiz_attempts: { Args: { _quiz_id: string }; Returns: number }
      save_attempt_draft: { Args: { _payload: Json; _quiz_id: string; _token: string }; Returns: undefined }
      interrupt_quiz_session: {
        Args: { _event_type: string; _question_index?: number; _quiz_id: string; _token: string }
        Returns: undefined
      }
      ai_quota: { Args: Record<PropertyKey, never>; Returns: Json }
      bank_save: { Args: { p_chapter: string; p_items: Json; p_subject: string }; Returns: number }
      bank_topics: { Args: Record<PropertyKey, never>; Returns: Json }
      copy_quiz: { Args: { p_quiz_id: string }; Returns: string }
      quiz_extras: { Args: { p_quiz_id: string }; Returns: Json }
      active_plan: { Args: { p_email: string }; Returns: string | null }
      delete_admin_quiz_files: { Args: { p_admin_email: string }; Returns: Json }
      my_package: { Args: Record<PropertyKey, never>; Returns: Json }
      quiz_branding: { Args: { p_quiz_id: string }; Returns: Json }
      remove_admin_package: { Args: { p_email: string }; Returns: number }
      set_admin_controls: {
        Args: {
          p_ai_limit: number | null
          p_blocked: Array<string>
          p_email: string
          p_hide_app_branding: boolean
          p_hide_student_watermark: boolean
          p_quiz_limit: number | null
          p_student_limit: number | null
        }
        Returns: undefined
      }
      quiz_logo: { Args: { p_quiz_id: string }; Returns: string | null }
      quiz_watermark: { Args: { p_quiz_id: string }; Returns: string | null }
      request_package: {
        Args: { p_account_holder: string; p_bank_name: string; p_plan: string; p_transaction_id: string }
        Returns: string
      }
      review_package_payment: { Args: { p_approve: boolean; p_id: string; p_note?: string }; Returns: undefined }
      set_admin_logo: { Args: { p_logo: string }; Returns: undefined }
      set_admin_watermark: { Args: { p_text: string }; Returns: undefined }
      set_payment_info: {
        Args: { p_account_number: string; p_account_title: string; p_bank_name: string; p_note: string }
        Returns: undefined
      }
      is_active_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_role: { Args: Record<PropertyKey, never>; Returns: string }
      quiz_session_action: {
        Args: {
          _action: string
          _name?: string
          _quiz_id: string
          _roll?: string
          _token?: string
        }
        Returns: Json
      }
      record_quiz_focus_violation: {
        Args: {
          _event_type: string
          _name: string
          _quiz_id: string
          _roll: string
        }
        Returns: undefined
      }
      review_quiz_retake: {
        Args: { _approve: boolean; _quiz_id: string; _user_id: string }
        Returns: undefined
      }
      student_get_quiz: { Args: { _quiz_id: string }; Returns: Json }
      submit_attempt: {
        Args: { _answers: Json; _name: string; _quiz_id: string; _roll: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
