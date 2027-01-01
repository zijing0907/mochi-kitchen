export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      account_erasures: {
        Row: {
          created_at: string
          files: string[]
          next_try_at: string
          sign_in_done: boolean
          tries: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          files?: string[]
          next_try_at?: string
          sign_in_done?: boolean
          tries?: number
          user_id: string
        }
        Update: {
          created_at?: string
          files?: string[]
          next_try_at?: string
          sign_in_done?: boolean
          tries?: number
          user_id?: string
        }
        Relationships: []
      }
      announcement_reads: {
        Row: {
          announcement_id: string
          guest_token_hash: string | null
          id: string
          read_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          guest_token_hash?: string | null
          id?: string
          read_at?: string
          user_id?: string | null
        }
        Update: {
          announcement_id?: string
          guest_token_hash?: string | null
          id?: string
          read_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          audience: string
          body_en: string
          body_zh: string
          created_at: string
          cta_path: string
          ends_at: string
          id: string
          is_active: boolean
          is_demo: boolean
          slug: string
          starts_at: string
          summary_en: string
          summary_zh: string
          title_en: string
          title_zh: string
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body_en: string
          body_zh: string
          created_at?: string
          cta_path?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          is_demo?: boolean
          slug: string
          starts_at?: string
          summary_en: string
          summary_zh: string
          title_en: string
          title_zh: string
        }
        Update: {
          audience?: string
          body_en?: string
          body_zh?: string
          created_at?: string
          cta_path?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          is_demo?: boolean
          slug?: string
          starts_at?: string
          summary_en?: string
          summary_zh?: string
          title_en?: string
          title_zh?: string
        }
        Relationships: []
      }
      branch_menu_overrides: {
        Row: {
          available: boolean
          branch_id: string
          dish_id: string
        }
        ComputedFields: never
        Insert: {
          available?: boolean
          branch_id: string
          dish_id: string
        }
        Update: {
          available?: boolean
          branch_id?: string
          dish_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "branch_menu_overrides_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      branches: {
        Row: {
          active: boolean
          address_en: string
          address_zh: string
          closes_at: string
          code: string
          created_at: string
          fictional: boolean
          id: string
          lat: number
          late_minutes: number
          lng: number
          name_en: string
          name_zh: string
          opens_at: string
          prep_minutes: number
          slot_capacity: number | null
          sort_order: number
          warn_minutes: number
          branch_open_for_asap: boolean | null
        }
        ComputedFields: "branch_open_for_asap"
        Insert: {
          active?: boolean
          address_en: string
          address_zh: string
          closes_at: string
          code: string
          created_at?: string
          fictional?: boolean
          id?: string
          lat: number
          late_minutes?: number
          lng: number
          name_en: string
          name_zh: string
          opens_at: string
          prep_minutes: number
          slot_capacity?: number | null
          sort_order?: number
          warn_minutes?: number
        }
        Update: {
          active?: boolean
          address_en?: string
          address_zh?: string
          closes_at?: string
          code?: string
          created_at?: string
          fictional?: boolean
          id?: string
          lat?: number
          late_minutes?: number
          lng?: number
          name_en?: string
          name_zh?: string
          opens_at?: string
          prep_minutes?: number
          slot_capacity?: number | null
          sort_order?: number
          warn_minutes?: number
        }
        Relationships: []
      }
      cafe_settings: {
        Row: {
          device_lock_minutes: number
          device_unused_days: number
          dining_access_minutes: number
          handover_late_minutes: number
          handover_warn_minutes: number
          hold_minutes: number
          id: boolean
          staff_invite_days: number
          support_reopen_days: number
          unpaid_online_expiry_minutes: number
        }
        ComputedFields: never
        Insert: {
          device_lock_minutes?: number
          device_unused_days?: number
          dining_access_minutes?: number
          handover_late_minutes?: number
          handover_warn_minutes?: number
          hold_minutes?: number
          id?: boolean
          staff_invite_days?: number
          support_reopen_days?: number
          unpaid_online_expiry_minutes?: number
        }
        Update: {
          device_lock_minutes?: number
          device_unused_days?: number
          dining_access_minutes?: number
          handover_late_minutes?: number
          handover_warn_minutes?: number
          hold_minutes?: number
          id?: boolean
          staff_invite_days?: number
          support_reopen_days?: number
          unpaid_online_expiry_minutes?: number
        }
        Relationships: []
      }
      cafe_tables: {
        Row: {
          active: boolean
          branch_id: string | null
          code: string
          created_at: string
          id: string
          table_no: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          branch_id?: string | null
          code: string
          created_at?: string
          id?: string
          table_no: string
        }
        Update: {
          active?: boolean
          branch_id?: string | null
          code?: string
          created_at?: string
          id?: string
          table_no?: string
        }
        Relationships: [
          {
            foreignKeyName: "cafe_tables_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      counter_payment_bills: {
        Row: {
          amount_sen: number
          payment_id: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          amount_sen: number
          payment_id: string
          session_id: string
        }
        Update: {
          amount_sen?: number
          payment_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "counter_payment_bills_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "counter_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_payment_bills_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "dining_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      counter_payments: {
        Row: {
          amount_sen: number
          branch_id: string
          cart_id: string | null
          cashier_id: string
          cashier_name: string
          change_sen: number | null
          coupon_id: string | null
          created_at: string
          demo_answer: string | null
          demo_silent_until: string | null
          device_id: string | null
          expires_at: string | null
          id: string
          method: string
          order_id: string | null
          receipt: Json | null
          received_sen: number | null
          reference: string | null
          request_id: string
          settled_at: string | null
          state: string
          takeaway: Json | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_sen: number
          branch_id: string
          cart_id?: string | null
          cashier_id: string
          cashier_name: string
          change_sen?: number | null
          coupon_id?: string | null
          created_at?: string
          demo_answer?: string | null
          demo_silent_until?: string | null
          device_id?: string | null
          expires_at?: string | null
          id?: string
          method: string
          order_id?: string | null
          receipt?: Json | null
          received_sen?: number | null
          reference?: string | null
          request_id: string
          settled_at?: string | null
          state?: string
          takeaway?: Json | null
          user_id?: string | null
        }
        Update: {
          amount_sen?: number
          branch_id?: string
          cart_id?: string | null
          cashier_id?: string
          cashier_name?: string
          change_sen?: number | null
          coupon_id?: string | null
          created_at?: string
          demo_answer?: string | null
          demo_silent_until?: string | null
          device_id?: string | null
          expires_at?: string | null
          id?: string
          method?: string
          order_id?: string | null
          receipt?: Json | null
          received_sen?: number | null
          reference?: string | null
          request_id?: string
          settled_at?: string | null
          state?: string
          takeaway?: Json | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "counter_payments_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_payments_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_payments_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_payments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          amount_off: number
          created_at: string
          expires_at: string | null
          held_for: string | null
          id: string
          item_categories: string[] | null
          kind: string
          max_discount: number | null
          min_spend: number
          modes: string[] | null
          percent_off: number | null
          period_key: string | null
          reward_code: string | null
          source: string
          title_en: string | null
          title_zh: string | null
          used_at: string | null
          user_id: string
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount_off: number
          created_at?: string
          expires_at?: string | null
          held_for?: string | null
          id?: string
          item_categories?: string[] | null
          kind?: string
          max_discount?: number | null
          min_spend?: number
          modes?: string[] | null
          percent_off?: number | null
          period_key?: string | null
          reward_code?: string | null
          source?: string
          title_en?: string | null
          title_zh?: string | null
          used_at?: string | null
          user_id: string
          voided_at?: string | null
        }
        Update: {
          amount_off?: number
          created_at?: string
          expires_at?: string | null
          held_for?: string | null
          id?: string
          item_categories?: string[] | null
          kind?: string
          max_discount?: number | null
          min_spend?: number
          modes?: string[] | null
          percent_off?: number | null
          period_key?: string | null
          reward_code?: string | null
          source?: string
          title_en?: string | null
          title_zh?: string | null
          used_at?: string | null
          user_id?: string
          voided_at?: string | null
        }
        Relationships: []
      }
      delivery_addresses: {
        Row: {
          building: string
          city: string
          created_at: string
          id: string
          is_default: boolean
          label: string
          last_used_at: string | null
          lat: number
          line: string
          lng: number
          note: string
          phone: string
          postcode: string
          recipient_name: string
          state: string
          unit: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          building?: string
          city?: string
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string
          last_used_at?: string | null
          lat: number
          line: string
          lng: number
          note?: string
          phone: string
          postcode?: string
          recipient_name: string
          state?: string
          unit?: string
          user_id: string
        }
        Update: {
          building?: string
          city?: string
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string
          last_used_at?: string | null
          lat?: number
          line?: string
          lng?: number
          note?: string
          phone?: string
          postcode?: string
          recipient_name?: string
          state?: string
          unit?: string
          user_id?: string
        }
        Relationships: []
      }
      delivery_failures: {
        Row: {
          asked_at: string | null
          asked_name: string | null
          back_at: string | null
          customer: string
          customer_at: string | null
          decided_at: string | null
          decided_by: string | null
          decided_name: string | null
          decided_role: string | null
          decision: string | null
          ended_at: string | null
          hold_until: string | null
          id: string
          meeting_note: string | null
          order_id: string
          reason: string | null
          reason_note: string | null
          reported_at: string
          returned_at: string | null
          returned_by: string | null
          rider: string
          rider_calls: number
          rider_name: string | null
          rider_since: string
          staff_calls: number
        }
        Insert: {
          asked_at?: string | null
          asked_name?: string | null
          back_at?: string | null
          customer?: string
          customer_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          decided_role?: string | null
          decision?: string | null
          ended_at?: string | null
          hold_until?: string | null
          id?: string
          meeting_note?: string | null
          order_id: string
          reason?: string | null
          reason_note?: string | null
          reported_at?: string
          returned_at?: string | null
          returned_by?: string | null
          rider?: string
          rider_calls?: number
          rider_name?: string | null
          rider_since?: string
          staff_calls?: number
        }
        Update: {
          asked_at?: string | null
          asked_name?: string | null
          back_at?: string | null
          customer?: string
          customer_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decided_name?: string | null
          decided_role?: string | null
          decision?: string | null
          ended_at?: string | null
          hold_until?: string | null
          id?: string
          meeting_note?: string | null
          order_id?: string
          reason?: string | null
          reason_note?: string | null
          reported_at?: string
          returned_at?: string | null
          returned_by?: string | null
          rider?: string
          rider_calls?: number
          rider_name?: string | null
          rider_since?: string
          staff_calls?: number
        }
        Relationships: [
          {
            foreignKeyName: "delivery_failures_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_fee_tiers: {
        Row: {
          fee: number
          up_to_km: number
        }
        ComputedFields: never
        Insert: {
          fee: number
          up_to_km: number
        }
        Update: {
          fee?: number
          up_to_km?: number
        }
        Relationships: []
      }
      delivery_settings: {
        Row: {
          buffer_minutes: number
          eta_spread_minutes: number
          free_from: number | null
          id: boolean
          max_km: number
          min_order: number
          minutes_per_km: number
          road_factor: number
        }
        ComputedFields: never
        Insert: {
          buffer_minutes?: number
          eta_spread_minutes?: number
          free_from?: number | null
          id?: boolean
          max_km?: number
          min_order?: number
          minutes_per_km?: number
          road_factor?: number
        }
        Update: {
          buffer_minutes?: number
          eta_spread_minutes?: number
          free_from?: number | null
          id?: boolean
          max_km?: number
          min_order?: number
          minutes_per_km?: number
          road_factor?: number
        }
        Relationships: []
      }
      dining_sessions: {
        Row: {
          access_expires_at: string
          coupon_id: string | null
          created_at: string
          guest_token: string | null
          id: string
          merged_into: string | null
          paid_at: string | null
          paying_id: string | null
          payment_status: string
          rating_experience: number | null
          rating_food: number | null
          review_comment: string | null
          reviewed_at: string | null
          status: string
          table_code: string
          table_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_expires_at: string
          coupon_id?: string | null
          created_at?: string
          guest_token?: string | null
          id?: string
          merged_into?: string | null
          paid_at?: string | null
          paying_id?: string | null
          payment_status?: string
          rating_experience?: number | null
          rating_food?: number | null
          review_comment?: string | null
          reviewed_at?: string | null
          status?: string
          table_code: string
          table_id: string
          user_id?: string | null
        }
        Update: {
          access_expires_at?: string
          coupon_id?: string | null
          created_at?: string
          guest_token?: string | null
          id?: string
          merged_into?: string | null
          paid_at?: string | null
          paying_id?: string | null
          payment_status?: string
          rating_experience?: number | null
          rating_food?: number | null
          review_comment?: string | null
          reviewed_at?: string | null
          status?: string
          table_code?: string
          table_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dining_sessions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dining_sessions_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "dining_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dining_sessions_paying_id_fkey"
            columns: ["paying_id"]
            isOneToOne: false
            referencedRelation: "counter_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dining_sessions_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "cafe_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      dish_stations: {
        Row: {
          dish_id: string
          station: string
        }
        ComputedFields: never
        Insert: {
          dish_id: string
          station: string
        }
        Update: {
          dish_id?: string
          station?: string
        }
        Relationships: []
      }
      guest_limit_hits: {
        Row: {
          action: string
          expires_at: string
          hits: number
          scope: string
          subject: string
          window_seconds: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          action: string
          expires_at: string
          hits: number
          scope: string
          subject: string
          window_seconds: number
          window_start: string
        }
        Update: {
          action?: string
          expires_at?: string
          hits?: number
          scope?: string
          subject?: string
          window_seconds?: number
          window_start?: string
        }
        Relationships: []
      }
      guest_limits: {
        Row: {
          action: string
          enabled: boolean
          max_hits: number
          scope: string
          window_seconds: number
        }
        ComputedFields: never
        Insert: {
          action: string
          enabled?: boolean
          max_hits: number
          scope: string
          window_seconds: number
        }
        Update: {
          action?: string
          enabled?: boolean
          max_hits?: number
          scope?: string
          window_seconds?: number
        }
        Relationships: []
      }
      handover_steps: {
        Row: {
          actor_id: string
          actor_name: string
          actor_role: string | null
          at: string
          details: Json
          device_id: string | null
          device_name: string | null
          ended_at: string | null
          id: string
          kind: string
          order_id: string
          state: string
        }
        Insert: {
          actor_id: string
          actor_name: string
          actor_role?: string | null
          at?: string
          details?: Json
          device_id?: string | null
          device_name?: string | null
          ended_at?: string | null
          id: string
          kind: string
          order_id: string
          state?: string
        }
        Update: {
          actor_id?: string
          actor_name?: string
          actor_role?: string | null
          at?: string
          details?: Json
          device_id?: string | null
          device_name?: string | null
          ended_at?: string | null
          id?: string
          kind?: string
          order_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "handover_steps_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handover_steps_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      held_orders: {
        Row: {
          branch_id: string
          business_date: string
          cart: NonNullable<Json>
          customer_name: string | null
          ended_at: string | null
          ended_at_device: string | null
          ended_by: string | null
          ended_name: string | null
          ended_request: string | null
          held_at: string
          held_by: string
          held_name: string
          id: string
          number: number
          request_id: string
          state: string
          total_sen: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          branch_id: string
          business_date: string
          cart: NonNullable<Json>
          customer_name?: string | null
          ended_at?: string | null
          ended_at_device?: string | null
          ended_by?: string | null
          ended_name?: string | null
          ended_request?: string | null
          held_at?: string
          held_by: string
          held_name: string
          id?: string
          number: number
          request_id: string
          state?: string
          total_sen: number
          user_id?: string | null
        }
        Update: {
          branch_id?: string
          business_date?: string
          cart?: NonNullable<Json>
          customer_name?: string | null
          ended_at?: string | null
          ended_at_device?: string | null
          ended_by?: string | null
          ended_name?: string | null
          ended_request?: string | null
          held_at?: string
          held_by?: string
          held_name?: string
          id?: string
          number?: number
          request_id?: string
          state?: string
          total_sen?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "held_orders_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "held_orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kitchen_marks: {
        Row: {
          changed_at: string
          changed_by: string | null
          crossed: boolean
          line_key: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at: string
          changed_by?: string | null
          crossed: boolean
          line_key: string
          order_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          crossed?: boolean
          line_key?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kitchen_marks_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      kitchen_notices: {
        Row: {
          at: string
          id: number
          items: Json | null
          order_id: string
          seen_at: string | null
          seen_by: string | null
          station: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: never
          items?: Json | null
          order_id: string
          seen_at?: string | null
          seen_by?: string | null
          station: string
        }
        Update: {
          at?: string
          id?: never
          items?: Json | null
          order_id?: string
          seen_at?: string | null
          seen_by?: string | null
          station?: string
        }
        Relationships: [
          {
            foreignKeyName: "kitchen_notices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      kitchen_stations: {
        Row: {
          order_id: string
          press_id: string
          ready_at: string
          ready_by: string | null
          settled: boolean
          station: string
        }
        ComputedFields: never
        Insert: {
          order_id: string
          press_id: string
          ready_at: string
          ready_by?: string | null
          settled?: boolean
          station: string
        }
        Update: {
          order_id?: string
          press_id?: string
          ready_at?: string
          ready_by?: string | null
          settled?: boolean
          station?: string
        }
        Relationships: [
          {
            foreignKeyName: "kitchen_stations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      membership_history: {
        Row: {
          created_at: string
          event: string
          from_tier: string
          id: string
          period_end: string | null
          period_start: string
          qualifying_spend: number
          seen_at: string | null
          to_tier: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          from_tier: string
          id?: string
          period_end?: string | null
          period_start: string
          qualifying_spend: number
          seen_at?: string | null
          to_tier: string
          user_id: string
        }
        Update: {
          created_at?: string
          event?: string
          from_tier?: string
          id?: string
          period_end?: string | null
          period_start?: string
          qualifying_spend?: number
          seen_at?: string | null
          to_tier?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "membership_history_from_tier_fkey"
            columns: ["from_tier"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "membership_history_to_tier_fkey"
            columns: ["to_tier"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["code"]
          },
        ]
      }
      membership_settings: {
        Row: {
          expiring_soon_days: number
          id: boolean
          points_expiry_months: number
          qualifying_months: number
          renewal_reminder_days: number
          welcome_bonus_points: number
        }
        ComputedFields: never
        Insert: {
          expiring_soon_days?: number
          id?: boolean
          points_expiry_months?: number
          qualifying_months?: number
          renewal_reminder_days?: number
          welcome_bonus_points?: number
        }
        Update: {
          expiring_soon_days?: number
          id?: boolean
          points_expiry_months?: number
          qualifying_months?: number
          renewal_reminder_days?: number
          welcome_bonus_points?: number
        }
        Relationships: []
      }
      membership_tiers: {
        Row: {
          birthday_reward: string | null
          code: string
          monthly_reward: string | null
          name_en: string
          name_zh: string
          points_multiplier: number
          rank: number
          renewal_spend: number
          upgrade_spend: number
          validity_months: number
        }
        ComputedFields: never
        Insert: {
          birthday_reward?: string | null
          code: string
          monthly_reward?: string | null
          name_en: string
          name_zh: string
          points_multiplier?: number
          rank: number
          renewal_spend: number
          upgrade_spend: number
          validity_months?: number
        }
        Update: {
          birthday_reward?: string | null
          code?: string
          monthly_reward?: string | null
          name_en?: string
          name_zh?: string
          points_multiplier?: number
          rank?: number
          renewal_spend?: number
          upgrade_spend?: number
          validity_months?: number
        }
        Relationships: []
      }
      notifications: {
        Row: {
          category: string
          created_at: string
          dedupe_key: string
          event_type: string
          expires_at: string
          guest_token_hash: string | null
          id: string
          payload: NonNullable<Json>
          read_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          dedupe_key: string
          event_type: string
          expires_at?: string
          guest_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          read_at?: string | null
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          dedupe_key?: string
          event_type?: string
          expires_at?: string
          guest_token_hash?: string | null
          id?: string
          payload?: NonNullable<Json>
          read_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      order_counters: {
        Row: {
          business_date: string
          last_no: number
        }
        ComputedFields: never
        Insert: {
          business_date: string
          last_no: number
        }
        Update: {
          business_date?: string
          last_no?: number
        }
        Relationships: []
      }
      order_events: {
        Row: {
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          details: Json
          device_id: string | null
          device_name: string | null
          from_status: string | null
          id: number
          kind: string
          order_id: string
          request_id: string | null
          to_status: string | null
        }
        Insert: {
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          details?: Json
          device_id?: string | null
          device_name?: string | null
          from_status?: string | null
          id?: never
          kind: string
          order_id: string
          request_id?: string | null
          to_status?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          details?: Json
          device_id?: string | null
          device_name?: string | null
          from_status?: string | null
          id?: never
          kind?: string
          order_id?: string
          request_id?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_events_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_payments: {
        Row: {
          amount: number
          created_at: string
          demo: boolean
          id: string
          method: string
          order_id: string
          outcome: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          demo?: boolean
          id?: string
          method: string
          order_id: string
          outcome: string
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          demo?: boolean
          id?: string
          method?: string
          order_id?: string
          outcome?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_refunds: {
        Row: {
          amount_sen: number
          approved_at: string | null
          approved_by: string | null
          approved_name: string | null
          asked_at: string
          asked_by: string
          asked_name: string
          branch_id: string
          coupon_back: boolean
          coupon_sen: number
          demo_answer: string | null
          demo_silent_until: string | null
          ended_at: string | null
          ended_by: string | null
          ended_name: string | null
          failure_id: string | null
          fee_sen: number
          gross_sen: number
          id: string
          is_full: boolean
          items: NonNullable<Json>
          method: string
          note: string | null
          order_id: string
          other_order_no: string | null
          payment_id: string | null
          points: number
          points_left: number | null
          reason: string
          receipt: Json | null
          reference: string | null
          request_id: string
          rounding_sen: number
          state: string
        }
        ComputedFields: never
        Insert: {
          amount_sen: number
          approved_at?: string | null
          approved_by?: string | null
          approved_name?: string | null
          asked_at?: string
          asked_by: string
          asked_name: string
          branch_id: string
          coupon_back?: boolean
          coupon_sen: number
          demo_answer?: string | null
          demo_silent_until?: string | null
          ended_at?: string | null
          ended_by?: string | null
          ended_name?: string | null
          failure_id?: string | null
          fee_sen?: number
          gross_sen: number
          id?: string
          is_full: boolean
          items: NonNullable<Json>
          method: string
          note?: string | null
          order_id: string
          other_order_no?: string | null
          payment_id?: string | null
          points?: number
          points_left?: number | null
          reason: string
          receipt?: Json | null
          reference?: string | null
          request_id: string
          rounding_sen: number
          state?: string
        }
        Update: {
          amount_sen?: number
          approved_at?: string | null
          approved_by?: string | null
          approved_name?: string | null
          asked_at?: string
          asked_by?: string
          asked_name?: string
          branch_id?: string
          coupon_back?: boolean
          coupon_sen?: number
          demo_answer?: string | null
          demo_silent_until?: string | null
          ended_at?: string | null
          ended_by?: string | null
          ended_name?: string | null
          failure_id?: string | null
          fee_sen?: number
          gross_sen?: number
          id?: string
          is_full?: boolean
          items?: NonNullable<Json>
          method?: string
          note?: string | null
          order_id?: string
          other_order_no?: string | null
          payment_id?: string | null
          points?: number
          points_left?: number | null
          reason?: string
          receipt?: Json | null
          reference?: string | null
          request_id?: string
          rounding_sen?: number
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_refunds_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "counter_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          branch_id: string | null
          branch_snapshot: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          collect_at: string | null
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          delivery_address: Json | null
          delivery_fee: number
          delivery_km: number | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_pref: string | null
          delivery_simulated: boolean
          dining_session_id: string | null
          discount: number
          eta_from: string | null
          eta_max_minutes: number | null
          eta_min_minutes: number | null
          eta_to: string | null
          fee_discount: number
          guest_token: string | null
          id: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_status: string
          pickup_date: string | null
          pickup_no: string | null
          pickup_when: string
          points_earned: number
          points_multiplier: number
          points_status: string
          prep_minutes: number | null
          qualified_at: string | null
          rating_delivery: number | null
          rating_order: number | null
          ready_at: string | null
          refunded_at: string | null
          refunded_sen: number
          remade_at: string | null
          remarks: string | null
          request_id: string | null
          review_comment: string | null
          reviewed_at: string | null
          rider_name: string | null
          rider_plate: string | null
          started_at: string | null
          status: string
          status_changed_at: string
          subtotal: number
          table_no: string | null
          taken_by: string | null
          total: number
          travel_minutes: number | null
          user_id: string | null
          delivery_trouble: Json | null
          in_kitchen: boolean | null
          leaving_at: string | null
          lines_made: string[] | null
          prep_start_at: string | null
          stations_left: string[] | null
        }
        ComputedFields:
          | "delivery_trouble"
          | "in_kitchen"
          | "leaving_at"
          | "lines_made"
          | "prep_start_at"
          | "stations_left"
        Insert: {
          branch_id?: string | null
          branch_snapshot?: Json | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          collect_at?: string | null
          completed_at?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_name?: string | null
          customer_phone?: string | null
          delivery_address?: Json | null
          delivery_fee?: number
          delivery_km?: number | null
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_pref?: string | null
          delivery_simulated?: boolean
          dining_session_id?: string | null
          discount?: number
          eta_from?: string | null
          eta_max_minutes?: number | null
          eta_min_minutes?: number | null
          eta_to?: string | null
          fee_discount?: number
          guest_token?: string | null
          id?: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at?: string | null
          payment_expires_at?: string | null
          payment_method?: string | null
          payment_status?: string
          pickup_date?: string | null
          pickup_no?: string | null
          pickup_when: string
          points_earned?: number
          points_multiplier?: number
          points_status?: string
          prep_minutes?: number | null
          qualified_at?: string | null
          rating_delivery?: number | null
          rating_order?: number | null
          ready_at?: string | null
          refunded_at?: string | null
          refunded_sen?: number
          remade_at?: string | null
          remarks?: string | null
          request_id?: string | null
          review_comment?: string | null
          reviewed_at?: string | null
          rider_name?: string | null
          rider_plate?: string | null
          started_at?: string | null
          status?: string
          status_changed_at?: string
          subtotal: number
          table_no?: string | null
          taken_by?: string | null
          total: number
          travel_minutes?: number | null
          user_id?: string | null
        }
        Update: {
          branch_id?: string | null
          branch_snapshot?: Json | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          collect_at?: string | null
          completed_at?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_name?: string | null
          customer_phone?: string | null
          delivery_address?: Json | null
          delivery_fee?: number
          delivery_km?: number | null
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_pref?: string | null
          delivery_simulated?: boolean
          dining_session_id?: string | null
          discount?: number
          eta_from?: string | null
          eta_max_minutes?: number | null
          eta_min_minutes?: number | null
          eta_to?: string | null
          fee_discount?: number
          guest_token?: string | null
          id?: string
          lines?: NonNullable<Json>
          mode?: string
          order_no?: string
          paid_at?: string | null
          payment_expires_at?: string | null
          payment_method?: string | null
          payment_status?: string
          pickup_date?: string | null
          pickup_no?: string | null
          pickup_when?: string
          points_earned?: number
          points_multiplier?: number
          points_status?: string
          prep_minutes?: number | null
          qualified_at?: string | null
          rating_delivery?: number | null
          rating_order?: number | null
          ready_at?: string | null
          refunded_at?: string | null
          refunded_sen?: number
          remade_at?: string | null
          remarks?: string | null
          request_id?: string | null
          review_comment?: string | null
          reviewed_at?: string | null
          rider_name?: string | null
          rider_plate?: string | null
          started_at?: string | null
          status?: string
          status_changed_at?: string
          subtotal?: number
          table_no?: string | null
          taken_by?: string | null
          total?: number
          travel_minutes?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_dining_session_id_fkey"
            columns: ["dining_session_id"]
            isOneToOne: false
            referencedRelation: "dining_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_counters: {
        Row: {
          branch_id: string
          last_no: number
          pickup_date: string
        }
        ComputedFields: never
        Insert: {
          branch_id: string
          last_no: number
          pickup_date: string
        }
        Update: {
          branch_id?: string
          last_no?: number
          pickup_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_counters_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      points_ledger: {
        Row: {
          created_at: string
          entry_type: string
          expires_at: string | null
          id: string
          order_id: string | null
          points: number
          reason: string
          redemption_id: string | null
          refund_id: string | null
          remaining: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_type: string
          expires_at?: string | null
          id?: string
          order_id?: string | null
          points: number
          reason: string
          redemption_id?: string | null
          refund_id?: string | null
          remaining?: number
          user_id: string
        }
        Update: {
          created_at?: string
          entry_type?: string
          expires_at?: string | null
          id?: string
          order_id?: string | null
          points?: number
          reason?: string
          redemption_id?: string | null
          refund_id?: string | null
          remaining?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "points_ledger_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "order_refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_key: string
          created_at: string
          date_of_birth: string | null
          display_name: string | null
          email: string | null
          erased_at: string | null
          full_name: string | null
          id: string
          member_code: string
          phone: string | null
          points: number
          tier_code: string
          tier_expires_at: string | null
          tier_started_at: string
          welcome_rewarded_at: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_key?: string
          created_at?: string
          date_of_birth?: string | null
          display_name?: string | null
          email?: string | null
          erased_at?: string | null
          full_name?: string | null
          id: string
          member_code?: string
          phone?: string | null
          points?: number
          tier_code?: string
          tier_expires_at?: string | null
          tier_started_at?: string
          welcome_rewarded_at?: string | null
        }
        Update: {
          avatar_key?: string
          created_at?: string
          date_of_birth?: string | null
          display_name?: string | null
          email?: string | null
          erased_at?: string | null
          full_name?: string | null
          id?: string
          member_code?: string
          phone?: string | null
          points?: number
          tier_code?: string
          tier_expires_at?: string | null
          tier_started_at?: string
          welcome_rewarded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_tier_code_fkey"
            columns: ["tier_code"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["code"]
          },
        ]
      }
      receipt_copies: {
        Row: {
          at: string
          branch_id: string
          id: number
          order_id: string | null
          payment_id: string | null
          refund_id: string | null
          reprint: boolean
          request_id: string
          sent_to: string | null
          staff_id: string
          staff_name: string
          way: string
          worked: boolean
        }
        ComputedFields: never
        Insert: {
          at?: string
          branch_id: string
          id?: never
          order_id?: string | null
          payment_id?: string | null
          refund_id?: string | null
          reprint: boolean
          request_id: string
          sent_to?: string | null
          staff_id: string
          staff_name: string
          way: string
          worked: boolean
        }
        Update: {
          at?: string
          branch_id?: string
          id?: never
          order_id?: string | null
          payment_id?: string | null
          refund_id?: string | null
          reprint?: boolean
          request_id?: string
          sent_to?: string | null
          staff_id?: string
          staff_name?: string
          way?: string
          worked?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "receipt_copies_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_copies_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_copies_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "counter_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipt_copies_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "order_refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_redemptions: {
        Row: {
          coupon_id: string
          created_at: string
          id: string
          points_cost: number
          request_id: string
          reward_code: string
          title_en: string
          title_zh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          coupon_id: string
          created_at?: string
          id?: string
          points_cost: number
          request_id: string
          reward_code: string
          title_en: string
          title_zh: string
          user_id: string
        }
        Update: {
          coupon_id?: string
          created_at?: string
          id?: string
          points_cost?: number
          request_id?: string
          reward_code?: string
          title_en?: string
          title_zh?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reward_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reward_redemptions_reward_code_fkey"
            columns: ["reward_code"]
            isOneToOne: false
            referencedRelation: "rewards_catalog"
            referencedColumns: ["code"]
          },
        ]
      }
      rewards_catalog: {
        Row: {
          active: boolean
          amount_off: number
          code: string
          item_categories: string[] | null
          kind: string
          max_discount: number | null
          min_spend: number
          min_tier_rank: number
          modes: string[] | null
          monthly_limit: number | null
          percent_off: number | null
          points_cost: number | null
          sort_order: number
          title_en: string
          title_zh: string
          valid_days: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount_off?: number
          code: string
          item_categories?: string[] | null
          kind: string
          max_discount?: number | null
          min_spend?: number
          min_tier_rank?: number
          modes?: string[] | null
          monthly_limit?: number | null
          percent_off?: number | null
          points_cost?: number | null
          sort_order?: number
          title_en: string
          title_zh: string
          valid_days?: number
        }
        Update: {
          active?: boolean
          amount_off?: number
          code?: string
          item_categories?: string[] | null
          kind?: string
          max_discount?: number | null
          min_spend?: number
          min_tier_rank?: number
          modes?: string[] | null
          monthly_limit?: number | null
          percent_off?: number | null
          points_cost?: number | null
          sort_order?: number
          title_en?: string
          title_zh?: string
          valid_days?: number
        }
        Relationships: []
      }
      rider_assignments: {
        Row: {
          arrived_at: string | null
          assigned_at: string
          door_at: string | null
          due_at: string | null
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          handed_at: string | null
          id: string
          order_id: string
          rider_id: string | null
          rider_name: string
          rider_plate: string
          seen_by: string | null
        }
        Insert: {
          arrived_at?: string | null
          assigned_at?: string
          door_at?: string | null
          due_at?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          handed_at?: string | null
          id?: string
          order_id: string
          rider_id?: string | null
          rider_name: string
          rider_plate: string
          seen_by?: string | null
        }
        Update: {
          arrived_at?: string | null
          assigned_at?: string
          door_at?: string | null
          due_at?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          handed_at?: string | null
          id?: string
          order_id?: string
          rider_id?: string | null
          rider_name?: string
          rider_plate?: string
          seen_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rider_assignments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rider_assignments_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "riders"
            referencedColumns: ["id"]
          },
        ]
      }
      riders: {
        Row: {
          active: boolean
          id: string
          name: string
          plate: string
        }
        Insert: {
          active?: boolean
          id?: string
          name: string
          plate: string
        }
        Update: {
          active?: boolean
          id?: string
          name?: string
          plate?: string
        }
        Relationships: []
      }
      role_invites: {
        Row: {
          branch_id: string | null
          branch_role: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          name: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          branch_role?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          name?: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          branch_id?: string | null
          branch_role?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          name?: string | null
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "role_invites_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_assignments: {
        Row: {
          active: boolean
          branch_id: string
          created_at: string
          granted_by: string | null
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          branch_id: string
          created_at?: string
          granted_by?: string | null
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          branch_id?: string
          created_at?: string
          granted_by?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_assignments_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      staff_audit: {
        Row: {
          action: string
          actor_id: string | null
          at: string
          branch_id: string | null
          device_id: string | null
          email: string | null
          id: number
          new_values: Json | null
          old_values: Json | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          at?: string
          branch_id?: string | null
          device_id?: string | null
          email?: string | null
          id?: never
          new_values?: Json | null
          old_values?: Json | null
          user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          at?: string
          branch_id?: string | null
          device_id?: string | null
          email?: string | null
          id?: never
          new_values?: Json | null
          old_values?: Json | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_audit_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_audit_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_device_sessions: {
        Row: {
          active_at: string
          device_id: string
          ended_at: string | null
          id: string
          kitchen: boolean
          started_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_at?: string
          device_id: string
          ended_at?: string | null
          id?: string
          kitchen?: boolean
          started_at?: string
          user_id: string
        }
        Update: {
          active_at?: string
          device_id?: string
          ended_at?: string | null
          id?: string
          kitchen?: boolean
          started_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_device_sessions_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_device_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      staff_devices: {
        Row: {
          authorised_at: string
          authorised_by: string
          branch_id: string
          expires_at: string
          id: string
          kind: string
          last_seen_at: string | null
          live_key: string
          model: string
          name: string
          number: number
          password_at: string | null
          paused_at: string | null
          request_id: string
          revoked_at: string | null
          revoked_by: string | null
          secret_hash: string
          wrong_pins: number
        }
        ComputedFields: never
        Insert: {
          authorised_at?: string
          authorised_by: string
          branch_id: string
          expires_at: string
          id?: string
          kind: string
          last_seen_at?: string | null
          live_key?: string
          model: string
          name: string
          number: number
          password_at?: string | null
          paused_at?: string | null
          request_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          secret_hash: string
          wrong_pins?: number
        }
        Update: {
          authorised_at?: string
          authorised_by?: string
          branch_id?: string
          expires_at?: string
          id?: string
          kind?: string
          last_seen_at?: string | null
          live_key?: string
          model?: string
          name?: string
          number?: number
          password_at?: string | null
          paused_at?: string | null
          request_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          secret_hash?: string
          wrong_pins?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_devices_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_members: {
        Row: {
          created_at: string
          name: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          name: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          created_at?: string
          name?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      staff_pin_salt: {
        Row: {
          id: boolean
          salt: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          salt: string
        }
        Update: {
          id?: boolean
          salt?: string
        }
        Relationships: []
      }
      staff_pin_tickets: {
        Row: {
          code: string
          device_id: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string
          device_id: string
          expires_at?: string
          user_id: string
        }
        Update: {
          code?: string
          device_id?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pin_tickets_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: true
            referencedRelation: "staff_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_pin_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      staff_pins: {
        Row: {
          pin_hash: string
          set_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          pin_hash: string
          set_at?: string
          user_id: string
        }
        Update: {
          pin_hash?: string
          set_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "staff_members"
            referencedColumns: ["user_id"]
          },
        ]
      }
      support_attachments: {
        Row: {
          created_at: string
          guest_token: string | null
          height: number
          id: string
          message_id: string | null
          mime: string
          object_path: string
          size_bytes: number
          ticket_id: string | null
          user_id: string | null
          width: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guest_token?: string | null
          height: number
          id?: string
          message_id?: string | null
          mime: string
          object_path: string
          size_bytes: number
          ticket_id?: string | null
          user_id?: string | null
          width: number
        }
        Update: {
          created_at?: string
          guest_token?: string | null
          height?: number
          id?: string
          message_id?: string | null
          mime?: string
          object_path?: string
          size_bytes?: number
          ticket_id?: string | null
          user_id?: string | null
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "support_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "support_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_attachments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_feedback: {
        Row: {
          body: string
          created_at: string
          guest_token: string | null
          id: string
          request_id: string
          topic: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          guest_token?: string | null
          id?: string
          request_id: string
          topic: string
          user_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          guest_token?: string | null
          id?: string
          request_id?: string
          topic?: string
          user_id?: string | null
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          author: string
          body: string
          created_at: string
          id: string
          request_id: string
          staff_user_id: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          author: string
          body: string
          created_at?: string
          id?: string
          request_id?: string
          staff_user_id?: string | null
          ticket_id: string
        }
        Update: {
          author?: string
          body?: string
          created_at?: string
          id?: string
          request_id?: string
          staff_user_id?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_events: {
        Row: {
          actor: string
          created_at: string
          event: string
          from_status: string | null
          id: string
          staff_user_id: string | null
          ticket_id: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          event: string
          from_status?: string | null
          id?: string
          staff_user_id?: string | null
          ticket_id: string
          to_status: string
        }
        Update: {
          actor?: string
          created_at?: string
          event?: string
          from_status?: string | null
          id?: string
          staff_user_id?: string | null
          ticket_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_items: {
        Row: {
          id: string
          line: NonNullable<Json>
          line_index: number
          order_id: string | null
          order_no: string
          quantity: number
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          line: NonNullable<Json>
          line_index: number
          order_id?: string | null
          order_no: string
          quantity: number
          ticket_id: string
        }
        Update: {
          id?: string
          line?: NonNullable<Json>
          line_index?: number
          order_id?: string | null
          order_no?: string
          quantity?: number
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_items_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          branch_id: string | null
          category: string
          close_reason: string | null
          closed_at: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          customer_read_at: string
          dining_session_id: string | null
          guest_token: string | null
          id: string
          last_message_at: string
          order_id: string | null
          parent_ticket_id: string | null
          preferred_resolution: string | null
          reference: string
          reopen_count: number
          request_id: string
          resolution_summary: string | null
          resolved_at: string | null
          status: string
          subject: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          category: string
          close_reason?: string | null
          closed_at?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          customer_read_at?: string
          dining_session_id?: string | null
          guest_token?: string | null
          id?: string
          last_message_at?: string
          order_id?: string | null
          parent_ticket_id?: string | null
          preferred_resolution?: string | null
          reference: string
          reopen_count?: number
          request_id: string
          resolution_summary?: string | null
          resolved_at?: string | null
          status?: string
          subject: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          branch_id?: string | null
          category?: string
          close_reason?: string | null
          closed_at?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          customer_read_at?: string
          dining_session_id?: string | null
          guest_token?: string | null
          id?: string
          last_message_at?: string
          order_id?: string | null
          parent_ticket_id?: string | null
          preferred_resolution?: string | null
          reference?: string
          reopen_count?: number
          request_id?: string
          resolution_summary?: string | null
          resolved_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_dining_session_id_fkey"
            columns: ["dining_session_id"]
            isOneToOne: false
            referencedRelation: "dining_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_parent_ticket_id_fkey"
            columns: ["parent_ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      welcome_codes: {
        Row: {
          code: string
          expires_on: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          expires_on?: string | null
          user_id?: string | null
        }
        Update: {
          code?: string
          expires_on?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ack_membership_events: { Args: { p_user_id: string }; Returns: undefined }
      add_notification: {
        Args: {
          p_category: string
          p_event: string
          p_guest: string
          p_key: string
          p_payload: Json
          p_user: string
        }
        Returns: undefined
      }
      advance_counter_payment: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      advance_counter_payments_at: {
        Args: { p_branch_id: string }
        Returns: undefined
      }
      advance_delivery: {
        Args: { p_force?: boolean; p_order_id: string }
        Returns: number
      }
      advance_delivery_orders: {
        Args: {
          p_force_order_id: string
          p_guest_token: string
          p_user_id: string
        }
        Returns: number
      }
      approve_decision: {
        Args: {
          p_actor: string
          p_desk?: string
          p_failure_id: string
          p_pin: string
        }
        Returns: Json
      }
      approve_refund: {
        Args: {
          p_actor: string
          p_amount_sen: number
          p_desk?: string
          p_pin: string
          p_refund_id: string
        }
        Returns: Json
      }
      ask_refund: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_expected_sen: number
          p_items: Json
          p_note: string
          p_order_id: string
          p_other_order_no: string
          p_reason: string
          p_request_id: string
        }
        Returns: Json
      }
      authorise_device: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_kind: string
          p_model: string
          p_name: string
          p_old_secret?: string
          p_request_id: string
          p_secret: string
        }
        Returns: Json
      }
      branch_of: {
        Args: { p_branch_id: string; p_dining_session_id: string }
        Returns: string
      }
      branch_open_for_asap: {
        Args: {
          p_branch: Omit<
            Database["public"]["Tables"]["branches"]["Row"],
            Database["public"]["Tables"]["branches"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      cancel_delivery_order: {
        Args: {
          p_guest_token: string
          p_order_id: string
          p_reason: string
          p_user_id: string
        }
        Returns: string
      }
      cancel_pickup_order: {
        Args: {
          p_guest_token: string
          p_order_id: string
          p_reason: string
          p_user_id: string
        }
        Returns: string
      }
      cancel_round_items: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_items: Json
          p_order_id: string
          p_pin: string
          p_request_id: string
        }
        Returns: Json
      }
      cancel_staff_invite: {
        Args: { p_actor: string; p_invite_id: string }
        Returns: string
      }
      check_device: {
        Args: {
          p_closed?: string
          p_desk?: string
          p_idle?: number
          p_idle_lock?: boolean
          p_secret: string
        }
        Returns: Json
      }
      check_own_pin: { Args: { p_actor: string; p_pin: string }; Returns: Json }
      choose_pin: {
        Args: {
          p_pin?: string
          p_save?: boolean
          p_secret: string
          p_ticket: string
        }
        Returns: string
      }
      claim_role_invites: { Args: { p_user_id: string }; Returns: number }
      close_desk: {
        Args: {
          p_action: string
          p_desk?: string
          p_device: Omit<
            Database["public"]["Tables"]["staff_devices"]["Row"],
            Database["public"]["Tables"]["staff_devices"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      close_desks_of: {
        Args: { p_action: string; p_lost?: boolean; p_user_id: string }
        Returns: undefined
      }
      collect_order: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_request_id: string
          p_scan: string
        }
        Returns: Json
      }
      complete_refund: {
        Args: { p_actor: string; p_refund_id: string }
        Returns: undefined
      }
      confirm_dining_payment: {
        Args: { p_session_id: string }
        Returns: boolean
      }
      confirm_return: {
        Args: {
          p_actor: string
          p_desk?: string
          p_failure_id: string
          p_request_id: string
        }
        Returns: string
      }
      count_wrong_pin: { Args: { p_device_id: string }; Returns: number }
      counter_coupon_off: {
        Args: {
          p_coupon_id: string
          p_lines: Json
          p_member_id: string
          p_mode: string
          p_subtotal: number
        }
        Returns: number
      }
      counter_payment: {
        Args: {
          p_actor: string
          p_desk?: string
          p_do?: string
          p_payment_id: string
        }
        Returns: Json
      }
      counter_payment_json: { Args: { p_payment_id: string }; Returns: Json }
      counter_receipt: { Args: { p_payment_id: string }; Returns: Json }
      coupon_saving: {
        Args: {
          p_coupon: Omit<
            Database["public"]["Tables"]["coupons"]["Row"],
            Database["public"]["Tables"]["coupons"]["ComputedFields"]
          >
          p_fee: number
          p_lines: Json
          p_mode: string
          p_subtotal: number
        }
        Returns: Record<string, unknown>
      }
      coupon_words: { Args: { p_coupon_id: string }; Returns: Json }
      decide_failure: {
        Args: {
          p_actor: string
          p_approval: string
          p_choice: string
          p_desk?: string
          p_expected_sen: number
          p_failure_id: string
          p_note: string
          p_pin: string
          p_reason: string
          p_request_id: string
        }
        Returns: Json
      }
      demo_delivery: {
        Args: {
          p_guest_token: string
          p_order_id: string
          p_user_id: string
          p_what: string
        }
        Returns: boolean
      }
      desk_may_place: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk: string
          p_role: string
          p_user_id?: string
        }
        Returns: boolean
      }
      desk_person: {
        Args: { p_desk: string; p_secret: string }
        Returns: string
      }
      device_lock_minutes: { Args: { p_kind: string }; Returns: number }
      device_of: { Args: { p_desk: string }; Returns: string }
      distance_km: {
        Args: { p_lat1: number; p_lat2: number; p_lng1: number; p_lng2: number }
        Returns: number
      }
      drop_invites_of: {
        Args: { p_branch_id: string; p_inviter: string }
        Returns: undefined
      }
      end_counter_payment: {
        Args: { p_payment_id: string; p_state: string }
        Returns: undefined
      }
      end_held_order: {
        Args: {
          p_action: string
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_held_id: string
          p_hold?: Json
          p_request_id: string
        }
        Returns: Json
      }
      ensure_member: {
        Args: {
          p_email: string
          p_name: string
          p_user_id: string
          p_welcome_code?: string
        }
        Returns: string
      }
      enter_kitchen: {
        Args: { p_actor: string; p_desk: string }
        Returns: boolean
      }
      enter_password: {
        Args: { p_secret: string; p_user_id: string }
        Returns: string
      }
      enter_pin: { Args: { p_pin: string; p_secret: string }; Returns: Json }
      erase_member: {
        Args: { p_user_id: string; p_welcome_code?: string }
        Returns: string
      }
      evaluate_active_member: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      evaluate_membership: { Args: { p_user_id: string }; Returns: undefined }
      expire_unpaid_orders: {
        Args: { p_guest_token: string; p_user_id: string }
        Returns: number
      }
      find_pickup: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_number: string
          p_order_id: string
          p_request_id: string
        }
        Returns: Json
      }
      finish_erasure: {
        Args: {
          p_files_done: boolean
          p_sign_in_done: boolean
          p_user_id: string
        }
        Returns: undefined
      }
      finish_kitchen: { Args: { p_order_id: string }; Returns: boolean }
      grant_points: {
        Args: {
          p_order_id: string
          p_points: number
          p_reason: string
          p_type: string
          p_user_id: string
        }
        Returns: boolean
      }
      guest_orders_topic: { Args: { p_token: string }; Returns: string }
      hand_to_rider: {
        Args: {
          p_actor: string
          p_assignment_id: string
          p_desk?: string
          p_here: boolean
          p_order_id: string
          p_request_id: string
        }
        Returns: Json
      }
      handover_board: {
        Args: { p_actor: string; p_branch_id: string; p_desk?: string }
        Returns: Json
      }
      handover_order: {
        Args: { p_actor: string; p_desk?: string; p_order_id: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hold_order: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_hold: Json
        }
        Returns: Json
      }
      in_kitchen: {
        Args: {
          p_order: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      invite_staff: {
        Args: {
          p_actor: string
          p_again?: boolean
          p_branch_id?: string
          p_email: string
          p_name: string
          p_role: string
        }
        Returns: string
      }
      issue_coupon: {
        Args: {
          p_expires_at: string
          p_period_key: string
          p_reward_code: string
          p_source: string
          p_user_id: string
        }
        Returns: string
      }
      issue_member_rewards: { Args: { p_user_id: string }; Returns: undefined }
      join_team: {
        Args: { p_name?: string; p_user_id: string }
        Returns: undefined
      }
      kitchen_board: {
        Args: { p_actor: string; p_branch_id: string; p_desk?: string }
        Returns: Json
      }
      kitchen_cross: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_marks: Json
        }
        Returns: number
      }
      kitchen_got_it: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_notices: number[]
        }
        Returns: string
      }
      kitchen_lines: {
        Args: { p_lines: Json; p_order_id: string }
        Returns: {
          key: string
          line: Json
          n: number
          qty: number
          station: string
        }[]
      }
      kitchen_put_back: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_station: string
        }
        Returns: string
      }
      kitchen_ready: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_press_id: string
          p_station: string
        }
        Returns: string
      }
      kitchen_undo: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_press_id: string
        }
        Returns: string
      }
      lines_made: {
        Args: {
          p_order: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      link_guest_bill: {
        Args: { p_guest_token: string; p_session_id: string; p_user_id: string }
        Returns: string
      }
      may_cook: {
        Args: { p_actor: string; p_branch_id: string; p_desk: string }
        Returns: boolean
      }
      may_give_role: {
        Args: { p_actor: string; p_branch_id: string; p_role: string }
        Returns: boolean
      }
      may_hear_staff: { Args: { p_topic: string }; Returns: boolean }
      member_multiplier: { Args: { p_member_id: string }; Returns: number }
      member_points_history: {
        Args: {
          p_filter: string
          p_limit: number
          p_offset: number
          p_user_id: string
        }
        Returns: {
          created_at: string
          entry_type: string
          expires_at: string
          id: string
          mode: string
          order_id: string
          order_no: string
          points: number
          reason: string
        }[]
      }
      member_qualifying_spend: {
        Args: { p_from: string; p_to: string; p_user_id: string }
        Returns: number
      }
      membership_period_end: {
        Args: { p_months: number; p_start: string }
        Returns: string
      }
      membership_snapshot: { Args: { p_user_id: string }; Returns: Json }
      ms: { Args: { p_at: string }; Returns: number }
      my_staff_access: { Args: Record<PropertyKey, never>; Returns: Json }
      new_member_code: { Args: Record<PropertyKey, never>; Returns: string }
      next_order_no: { Args: { p_at?: string }; Returns: string }
      note_call: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_request_id: string
        }
        Returns: string
      }
      note_customer: {
        Args: {
          p_actor: string
          p_desk?: string
          p_failure_id: string
          p_note: string
          p_request_id: string
          p_what: string
        }
        Returns: Json
      }
      note_device: {
        Args: {
          p_action: string
          p_actor?: string
          p_at?: string
          p_device: Omit<
            Database["public"]["Tables"]["staff_devices"]["Row"],
            Database["public"]["Tables"]["staff_devices"]["ComputedFields"]
          >
          p_new?: Json
          p_old?: Json
          p_user_id?: string
        }
        Returns: undefined
      }
      note_receipt_copy: {
        Args: {
          p_actor: string
          p_desk?: string
          p_later: boolean
          p_order_id: string
          p_payment_id: string
          p_refund_id: string
          p_request_id: string
          p_sent_to: string
          p_way: string
          p_worked: boolean
        }
        Returns: Json
      }
      note_refund: {
        Args: { p_action: string; p_actor: string; p_refund_id: string }
        Returns: undefined
      }
      note_staff_change: {
        Args: {
          p_action: string
          p_actor: string
          p_branch_id: string
          p_email: string
          p_new: Json
          p_old: Json
          p_user_id: string
        }
        Returns: undefined
      }
      notification_feed: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_guest: string
          p_limit?: number
          p_tab: string
          p_user: string
        }
        Returns: Json
      }
      open_desk: {
        Args: { p_desk: string }
        Returns: {
          branch_id: string
          device_id: string
          role: string
          user_id: string
        }[]
      }
      open_pin_ticket: {
        Args: { p_secret: string; p_user_id: string }
        Returns: Json
      }
      order_history: {
        Args: {
          p_dish_ids: string[]
          p_guest_token: string
          p_limit: number
          p_mode: string
          p_offset: number
          p_query: string
          p_since: string
          p_tab: string
          p_user_id: string
        }
        Returns: {
          group_key: string
          orders: Json
          session: Json
          sort_at: string
        }[]
      }
      order_refund: {
        Args: {
          p_actor: string
          p_desk?: string
          p_do?: string
          p_refund_id: string
        }
        Returns: Json
      }
      own_pin_tries: { Args: { p_actor: string }; Returns: number }
      pay_delivery_order: {
        Args: {
          p_guest_token: string
          p_method: string
          p_order_id: string
          p_succeed: boolean
          p_user_id: string
        }
        Returns: string
      }
      pay_pickup_order: {
        Args: {
          p_guest_token: string
          p_method: string
          p_order_id: string
          p_succeed: boolean
          p_user_id: string
        }
        Returns: string
      }
      pickup_collect_time: {
        Args: {
          p_branch: Omit<
            Database["public"]["Tables"]["branches"]["Row"],
            Database["public"]["Tables"]["branches"]["ComputedFields"]
          >
          p_collect_at: string
          p_when: string
        }
        Returns: string
      }
      pin_hash: { Args: { p_pin: string }; Returns: string }
      pin_refusals: { Args: { p_user_id: string }; Returns: number }
      pin_ticket_person: {
        Args: { p_secret: string; p_ticket: string }
        Returns: string
      }
      place_delivery_order: {
        Args: {
          p_address: Json
          p_coupon_id: string
          p_guest_token: string
          p_lat: number
          p_lines: Json
          p_lng: number
          p_name: string
          p_phone: string
          p_pref: string
          p_remarks: string
          p_request_id: string
          p_subtotal: number
          p_user_id: string
        }
        Returns: {
          branch_id: string | null
          branch_snapshot: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          collect_at: string | null
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          delivery_address: Json | null
          delivery_fee: number
          delivery_km: number | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_pref: string | null
          delivery_simulated: boolean
          dining_session_id: string | null
          discount: number
          eta_from: string | null
          eta_max_minutes: number | null
          eta_min_minutes: number | null
          eta_to: string | null
          fee_discount: number
          guest_token: string | null
          id: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_status: string
          pickup_date: string | null
          pickup_no: string | null
          pickup_when: string
          points_earned: number
          points_multiplier: number
          points_status: string
          prep_minutes: number | null
          qualified_at: string | null
          rating_delivery: number | null
          rating_order: number | null
          ready_at: string | null
          refunded_at: string | null
          refunded_sen: number
          remarks: string | null
          request_id: string | null
          review_comment: string | null
          reviewed_at: string | null
          rider_name: string | null
          rider_plate: string | null
          started_at: string | null
          status: string
          status_changed_at: string
          subtotal: number
          table_no: string | null
          taken_by: string | null
          total: number
          travel_minutes: number | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      place_order: {
        Args: {
          p_coupon_id: string
          p_guest_token: string
          p_lines: Json
          p_mode: string
          p_pickup_when: string
          p_request_id: string
          p_subtotal: number
          p_table_no: string
          p_user_id: string
        }
        Returns: {
          branch_id: string | null
          branch_snapshot: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          collect_at: string | null
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          delivery_address: Json | null
          delivery_fee: number
          delivery_km: number | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_pref: string | null
          delivery_simulated: boolean
          dining_session_id: string | null
          discount: number
          eta_from: string | null
          eta_max_minutes: number | null
          eta_min_minutes: number | null
          eta_to: string | null
          fee_discount: number
          guest_token: string | null
          id: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_status: string
          pickup_date: string | null
          pickup_no: string | null
          pickup_when: string
          points_earned: number
          points_multiplier: number
          points_status: string
          prep_minutes: number | null
          qualified_at: string | null
          rating_delivery: number | null
          rating_order: number | null
          ready_at: string | null
          refunded_at: string | null
          refunded_sen: number
          remarks: string | null
          request_id: string | null
          review_comment: string | null
          reviewed_at: string | null
          rider_name: string | null
          rider_plate: string | null
          started_at: string | null
          status: string
          status_changed_at: string
          subtotal: number
          table_no: string | null
          taken_by: string | null
          total: number
          travel_minutes: number | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      place_pickup_order: {
        Args: {
          p_branch_id: string
          p_collect_at: string
          p_coupon_id: string
          p_guest_token: string
          p_lines: Json
          p_name: string
          p_phone: string
          p_remarks: string
          p_request_id: string
          p_subtotal: number
          p_user_id: string
          p_when: string
        }
        Returns: {
          branch_id: string | null
          branch_snapshot: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          collect_at: string | null
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          delivery_address: Json | null
          delivery_fee: number
          delivery_km: number | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_pref: string | null
          delivery_simulated: boolean
          dining_session_id: string | null
          discount: number
          eta_from: string | null
          eta_max_minutes: number | null
          eta_min_minutes: number | null
          eta_to: string | null
          fee_discount: number
          guest_token: string | null
          id: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_status: string
          pickup_date: string | null
          pickup_no: string | null
          pickup_when: string
          points_earned: number
          points_multiplier: number
          points_status: string
          prep_minutes: number | null
          qualified_at: string | null
          rating_delivery: number | null
          rating_order: number | null
          ready_at: string | null
          refunded_at: string | null
          refunded_sen: number
          remarks: string | null
          request_id: string | null
          review_comment: string | null
          reviewed_at: string | null
          rider_name: string | null
          rider_plate: string | null
          started_at: string | null
          status: string
          status_changed_at: string
          subtotal: number
          table_no: string | null
          taken_by: string | null
          total: number
          travel_minutes: number | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      place_staff: {
        Args: {
          p_branch_id: string
          p_by: string
          p_name: string
          p_role: string
          p_user_id: string
        }
        Returns: undefined
      }
      popular_dishes: {
        Args: { p_branch_id: string; p_days?: number }
        Returns: string[]
      }
      prep_start_at: {
        Args: {
          p_order: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string
      }
      proven_email: { Args: { p_user_id: string }; Returns: string }
      put_on_hold: {
        Args: { p_actor: string; p_branch_id: string; p_hold: Json }
        Returns: Json
      }
      read_notifications: {
        Args: {
          p_guest: string
          p_id?: string
          p_tab: string
          p_through?: string
          p_user: string
        }
        Returns: undefined
      }
      redeem_reward: {
        Args: { p_request_id: string; p_reward_code: string; p_user_id: string }
        Returns: Json
      }
      refund_base: { Args: { p_order_id: string }; Returns: Json }
      refund_json: { Args: { p_refund_id: string }; Returns: Json }
      refund_quote: {
        Args: { p_items: Json; p_order_id: string }
        Returns: Json
      }
      release_welcome_code: {
        Args: { p_welcome_code: string }
        Returns: undefined
      }
      rename_device: {
        Args: {
          p_actor: string
          p_desk?: string
          p_device_id: string
          p_name: string
        }
        Returns: string
      }
      replace_rider: {
        Args: {
          p_actor: string
          p_assignment_id: string
          p_desk?: string
          p_order_id: string
          p_reason: string
          p_request_id: string
        }
        Returns: Json
      }
      retire_unused_devices: {
        Args: { p_branch_id: string }
        Returns: undefined
      }
      review_dining_session: {
        Args: {
          p_comment: string
          p_guest_token: string
          p_rating_experience: number
          p_rating_food: number
          p_session_id: string
          p_user_id: string
        }
        Returns: string
      }
      review_order: {
        Args: {
          p_comment: string
          p_guest_token: string
          p_order_id: string
          p_rating_delivery: number
          p_rating_order: number
          p_user_id: string
        }
        Returns: string
      }
      revoke_device: {
        Args: { p_actor: string; p_desk?: string; p_device_id: string }
        Returns: string
      }
      ring_customer: {
        Args: { p_guest_token: string; p_user_id: string }
        Returns: undefined
      }
      ring_device: { Args: { p_live_key: string }; Returns: undefined }
      ring_device_pages: { Args: { p_branch_id: string }; Returns: undefined }
      ring_devices_at: { Args: { p_branch_id: string }; Returns: undefined }
      ring_staff_at: { Args: { p_branch_id: string }; Returns: undefined }
      save_delivery_address: {
        Args: {
          p_building: string
          p_city: string
          p_default: boolean
          p_id: string
          p_label: string
          p_lat: number
          p_line: string
          p_lng: number
          p_name: string
          p_note: string
          p_phone: string
          p_postcode: string
          p_state: string
          p_unit: string
          p_user_id: string
        }
        Returns: string
      }
      set_branch_limits: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_desk?: string
          p_late: number
          p_warn: number
        }
        Returns: string
      }
      set_staff_access: {
        Args: {
          p_active: boolean
          p_actor: string
          p_branch_id?: string
          p_role: string
          p_user_id: string
          p_version: number
        }
        Returns: string
      }
      settle_counter_payment: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      settle_kitchen: { Args: { p_order_id?: string }; Returns: undefined }
      staff_can: {
        Args: { p_branch_id?: string; p_permission: string; p_user_id: string }
        Returns: boolean
      }
      staff_device_history: {
        Args: {
          p_actor: string
          p_desk?: string
          p_device_id: string
          p_limit?: number
        }
        Returns: Json
      }
      staff_device_list: {
        Args: { p_actor: string; p_branch_id?: string; p_desk?: string }
        Returns: Json
      }
      staff_may: {
        Args: {
          p_branch_id?: string
          p_desk?: string
          p_permission: string
          p_user_id: string
        }
        Returns: boolean
      }
      staff_move_order: {
        Args: {
          p_actor: string
          p_desk?: string
          p_order_id: string
          p_status: string
        }
        Returns: string
      }
      staff_name: { Args: { p_user_id: string }; Returns: string }
      staff_orders: {
        Args: { p_actor: string; p_branch_id?: string; p_limit?: number }
        Returns: {
          branch_id: string | null
          branch_snapshot: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          collect_at: string | null
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          delivery_address: Json | null
          delivery_fee: number
          delivery_km: number | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_pref: string | null
          delivery_simulated: boolean
          dining_session_id: string | null
          discount: number
          eta_from: string | null
          eta_max_minutes: number | null
          eta_min_minutes: number | null
          eta_to: string | null
          fee_discount: number
          guest_token: string | null
          id: string
          lines: NonNullable<Json>
          mode: string
          order_no: string
          paid_at: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_status: string
          pickup_date: string | null
          pickup_no: string | null
          pickup_when: string
          points_earned: number
          points_multiplier: number
          points_status: string
          prep_minutes: number | null
          qualified_at: string | null
          rating_delivery: number | null
          rating_order: number | null
          ready_at: string | null
          refunded_at: string | null
          refunded_sen: number
          remarks: string | null
          request_id: string | null
          review_comment: string | null
          reviewed_at: string | null
          rider_name: string | null
          rider_plate: string | null
          started_at: string | null
          status: string
          status_changed_at: string
          subtotal: number
          table_no: string | null
          taken_by: string | null
          total: number
          travel_minutes: number | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      staff_role_at: {
        Args: { p_branch_id: string; p_user_id: string }
        Returns: string
      }
      staff_role_can: {
        Args: { p_permission: string; p_role: string }
        Returns: boolean
      }
      staff_send_round: {
        Args: {
          p_actor: string
          p_branch_id: string
          p_coupon_id: string
          p_desk?: string
          p_expected_sen: number
          p_lines: Json
          p_member_id: string
          p_note: string
          p_request_id: string
          p_session_id: string
          p_subtotal: number
          p_table_id: string
        }
        Returns: Json
      }
      staff_team: {
        Args: { p_actor: string; p_branch_id?: string }
        Returns: Json
      }
      start_counter_payment: {
        Args: {
          p_actor: string
          p_bills: string[]
          p_branch_id: string
          p_cart: Json
          p_desk?: string
          p_expected_sen: number
          p_method: string
          p_received_sen: number
          p_request_id: string
        }
        Returns: Json
      }
      start_desk: {
        Args: {
          p_device: Omit<
            Database["public"]["Tables"]["staff_devices"]["Row"],
            Database["public"]["Tables"]["staff_devices"]["ComputedFields"]
          >
          p_method: string
          p_user_id: string
        }
        Returns: string
      }
      stations_left: {
        Args: {
          p_order: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      support_add_message: {
        Args: {
          p_attachments?: string[]
          p_body: string
          p_guest: string
          p_reopen?: boolean
          p_request_id: string
          p_ticket: string
          p_user: string
        }
        Returns: string
      }
      support_attach: {
        Args: {
          p_attachments: string[]
          p_guest: string
          p_message: string
          p_ticket: string
          p_user: string
        }
        Returns: undefined
      }
      support_close_ticket: {
        Args: {
          p_action: string
          p_guest: string
          p_ticket: string
          p_user: string
        }
        Returns: string
      }
      support_expire_resolved: {
        Args: { p_guest: string; p_user: string }
        Returns: undefined
      }
      support_mark_read: {
        Args: {
          p_guest: string
          p_message: string
          p_ticket: string
          p_user: string
        }
        Returns: undefined
      }
      support_staff_update: {
        Args: {
          p_body?: string
          p_request_id?: string
          p_staff: string
          p_status?: string
          p_ticket: string
        }
        Returns: string
      }
      support_submit_feedback: {
        Args: {
          p_body: string
          p_guest: string
          p_request_id: string
          p_topic: string
          p_user: string
        }
        Returns: string
      }
      support_submit_ticket: {
        Args: {
          p_attachments?: string[]
          p_body: string
          p_category: string
          p_force?: boolean
          p_guest: string
          p_items?: Json
          p_order_id?: string
          p_parent?: string
          p_request_id: string
          p_resolution?: string
          p_subject: string
          p_user: string
        }
        Returns: Json
      }
      support_ticket_detail: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_guest: string
          p_limit?: number
          p_ticket: string
          p_user: string
        }
        Returns: Json
      }
      support_ticket_list: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_filter?: string
          p_guest: string
          p_limit?: number
          p_user: string
        }
        Returns: Json
      }
      sync_notification_reminders: {
        Args: { p_guest: string; p_user: string }
        Returns: undefined
      }
      take_back_points: {
        Args: {
          p_order_id: string
          p_points: number
          p_refund_id: string
          p_user_id: string
        }
        Returns: number
      }
      take_erasure_work: {
        Args: { p_limit?: number; p_user_id?: string }
        Returns: {
          created_at: string
          files: string[]
          next_try_at: string
          sign_in_done: boolean
          tries: number
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "account_erasures"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      take_guest_turn: {
        Args: {
          p_action: string
          p_guest: string
          p_network: string
          p_request_id: string
          p_table: string
        }
        Returns: number
      }
      tell_kitchen: {
        Args: {
          p_items: Json
          p_order: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      undo_handover: {
        Args: { p_actor: string; p_desk?: string; p_step_id: string }
        Returns: string
      }
      unsold_at: { Args: { p_branch_id: string; p_lines: Json }; Returns: Json }
      update_member_profile: {
        Args: {
          p_avatar: string
          p_display_name: string
          p_dob: string
          p_full_name: string
          p_phone: string
          p_user_id: string
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "staff"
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
    Enums: {
      app_role: ["admin", "staff"],
    },
  },
} as const
