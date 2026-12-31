import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { profileApi } from '../services/profileApi';
import { useAuth } from '../../../contexts/AuthContext';
import { QUERY_KEYS } from '../../../lib/queryClient';
import {
  PersonalInfoFormValues,
  BusinessInfoFormValues,
  AddressInfoFormValues,
  NotificationPreferences,
  SellerProfileData,
} from '../types';

export const PROFILE_QUERY_KEY = QUERY_KEYS.sellerProfile;

export function useProfileManagement() {
  const queryClient = useQueryClient();
  const { user, updateProfileState } = useAuth();

  const query = useQuery<SellerProfileData, Error>({
    queryKey: [...PROFILE_QUERY_KEY, user?.id || 'guest'],
    queryFn: async () => {
      return await profileApi.getProfile(false);
    },
    staleTime: Infinity,
  });

  const invalidateAndSync = async (updatedData?: Partial<SellerProfileData>) => {
    if (updatedData) {
      updateProfileState(updatedData as any);
      queryClient.setQueryData([...PROFILE_QUERY_KEY, user?.id || 'guest'], (prev: SellerProfileData | undefined) =>
        prev ? { ...prev, ...updatedData } : updatedData
      );
    } else {
      await queryClient.invalidateQueries({ queryKey: [...PROFILE_QUERY_KEY, user?.id || 'guest'] });
    }
  };

  const updatePersonalMutation = useMutation({
    mutationFn: async (values: PersonalInfoFormValues) => {
      return await profileApi.updatePersonalInfo(values);
    },
    onSuccess: async (data) => {
      await invalidateAndSync(data);
    },
  });

  const updateBusinessMutation = useMutation({
    mutationFn: async (values: BusinessInfoFormValues) => {
      return await profileApi.updateBusinessInfo(values);
    },
    onSuccess: async (data) => {
      await invalidateAndSync(data);
    },
  });

  const updateAddressMutation = useMutation({
    mutationFn: async (values: AddressInfoFormValues) => {
      return await profileApi.updateAddressInfo(values);
    },
    onSuccess: async (data) => {
      await invalidateAndSync(data);
    },
  });

  const updateNotificationsMutation = useMutation({
    mutationFn: async (prefs: NotificationPreferences) => {
      return await profileApi.updateNotificationPreferences(prefs);
    },
    onSuccess: async (data) => {
      await invalidateAndSync(data);
    },
  });

  return {
    profile: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,

    // Mutations
    updatePersonal: updatePersonalMutation.mutateAsync,
    isUpdatingPersonal: updatePersonalMutation.isPending,

    updateBusiness: updateBusinessMutation.mutateAsync,
    isUpdatingBusiness: updateBusinessMutation.isPending,

    updateAddress: updateAddressMutation.mutateAsync,
    isUpdatingAddress: updateAddressMutation.isPending,

    updateNotifications: updateNotificationsMutation.mutateAsync,
    isUpdatingNotifications: updateNotificationsMutation.isPending,

    // Upload & Security Helpers
    uploadAvatar: profileApi.uploadAvatar.bind(profileApi),
    changePassword: profileApi.changePassword.bind(profileApi),
    sendPasswordResetOtp: profileApi.sendPasswordResetOtp.bind(profileApi),
    updateMobileNumber: profileApi.updateMobileNumber.bind(profileApi),
    updateEmailAddress: profileApi.updateEmailAddress.bind(profileApi),
    invalidateAndSync,
  };
}
