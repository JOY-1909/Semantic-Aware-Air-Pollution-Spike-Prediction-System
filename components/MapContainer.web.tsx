import React from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';

type Props = {
    latitude: number;
    longitude: number;
};

export default function MapContainer({ latitude, longitude }: Props) {
    // Calculate a small bounding box around the coordinates for OpenStreetMap
    const bbox = `${longitude - 0.05},${latitude - 0.05},${longitude + 0.05},${latitude + 0.05}`;

    // NOTE: On React Native Web, we can directly render an iframe element
    const IframeMap = () => React.createElement('iframe', {
        src: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude},${longitude}`,
        style: { width: '100%', height: '100%', border: 'none' },
        title: "Web Map"
    });

    return (
        <View style={styles.webContainer}>
            <IframeMap />
        </View>
    );
}

const styles = StyleSheet.create({
    webContainer: {
        flex: 1,
        width: Dimensions.get('window').width,
        height: Dimensions.get('window').height,
        backgroundColor: '#e5e5e5'
    }
});
