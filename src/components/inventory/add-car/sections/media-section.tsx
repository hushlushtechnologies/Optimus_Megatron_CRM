"use client";

import type { Dispatch, SetStateAction } from "react";
import { Images } from "lucide-react";
import { FormSection, FormNotice } from "@/src/components/shared/forms/form-page";
import { Divider } from "@/src/components/ui/divider";
import { ImageGallery } from "@/src/components/inventory/add-car/media/image-gallery";
import { VideoGallery } from "@/src/components/inventory/add-car/media/video-gallery";
import { EngineAudioGallery } from "@/src/components/inventory/add-car/media/engine-audio-gallery";
import type { CarMedia } from "@/src/lib/types/inventory";

interface MediaSectionProps { invalid?: boolean; carId: string | null; media: CarMedia[]; onMediaChange: Dispatch<SetStateAction<CarMedia[]>>; }

export function MediaSection({ invalid = false, carId, media, onMediaChange }: MediaSectionProps) {
  const images = media.filter((item) => item.media_type === "image");
  const videos = media.filter((item) => item.media_type === "video");
  const audioClips = media.filter((item) => item.media_type === "audio");
  return (
    <FormSection id="media" invalid={invalid} title="Media" description="Manage listing photos, videos and engine audio. Uploads save independently of this form." icon={<Images className="size-5" />}>
      {!carId ? <FormNotice>Save a vehicle draft first to enable media uploads. At least one image is required to publish.</FormNotice> : <>
        {images.length === 0 && <FormNotice>Upload at least one photo before publishing this listing.</FormNotice>}
        <ImageGallery carId={carId} images={images} onImagesChange={(updater) => onMediaChange((prev) => updater(prev.filter((item) => item.media_type === "image")).concat(prev.filter((item) => item.media_type !== "image")))} />
        <Divider />
        <VideoGallery carId={carId} videos={videos} onVideosChange={(updater) => onMediaChange((prev) => updater(prev.filter((item) => item.media_type === "video")).concat(prev.filter((item) => item.media_type !== "video")))} />
        <Divider />
        <EngineAudioGallery carId={carId} audioClips={audioClips} onAudioChange={(updater) => onMediaChange((prev) => updater(prev.filter((item) => item.media_type === "audio")).concat(prev.filter((item) => item.media_type !== "audio")))} />
      </>}
    </FormSection>
  );
}
